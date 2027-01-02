// What friends' apps say to each other over the squad link: one JSON object per message.
// A friend is known but not trusted, so everything read here is checked field by field
// and copied into a new object; anything else makes the whole message invalid.

import { DAMAGE_CAP } from "../config/shared/damageCapTypes";
import type { MissionRunStats } from "../config/shared/missionStatsTypes";
import { isPlayerName } from "./friendCode";
import { reviveMissionStats } from "./missionStatsRecord";
import type { NextMilestone, RewardRotation } from "./endlessRotationParser";
import { readSharedArbiRun, type SharedArbiRun } from "./sharedArbiRun";
import { readSharedPtRun, type SharedPtRun } from "./sharedPtRun";
import type { SharedPayout } from "./squadPayout";
import {
  count,
  InvalidMessage,
  list,
  numberIn,
  orNull,
  percent,
  rate,
  record,
  seconds,
  text,
} from "./squadFields";

/** 2: finished missions, and messages of a kind not known here are skipped. */
export const PROTOCOL_VERSION = 2;
/** Room for a very long arbitration; most messages are under 1 KB. */
export const MAX_MESSAGE_BYTES = 256 * 1024;
export const MAX_HITS_PER_MESSAGE = 20;

/** The game writes its log late, and a dropped link takes a moment to come back. */
export const MAX_ENDED_AGO_SEC = 120;
/** The largest number the game's own floats hold. */
const MAX_DAMAGE = 3.5e38;
const ROTATIONS: readonly RewardRotation[] = ["A", "B", "C"];
const MILESTONE_UNITS: readonly NextMilestone["unit"][] = ["minute", "wave", "round", "excavator"];
const MAX_CONDUITS = 4;
const MISSION_TYPE = /^MT_[A-Z0-9_]{1,40}$/;
const DAMAGE_TYPE = /^DT_[A-Z_]{1,32}$/;
/** A game path, or only its last segment. */
const WEAPON = /^[\w/]{1,200}$/;
/** A part or a relic, by its game path. */
const ITEM = /^\/Lotus\/[\w/]{1,180}$/;
/** A plan shares what it can open now, not everything it holds. */
export const MAX_SHARED_PARTS = 200;
export const MAX_SHARED_RELICS = 100;
/** An enemy as the logs of the whole squad name it: "InfestedRunner1999Avatar211". */
const TARGET = /^\w{1,100}$/;

interface SharedPace {
  kills: number;
  recentKpm: number | null;
  averageKpm: number | null;
}

/** The figures of a live arbitration that only the host's log holds. */
export interface SharedArbitration {
  elapsedSec: number;
  drones: number;
  totalEnemies: number;
  expectedVitusMean: number | null;
  expectedVitusStd: number | null;
  avgDroneIntervalSec: number | null;
  saturationPct: number | null;
}

/** A hit past the damage cap by the player who sends it. */
export interface SharedHit {
  /** Damage without the cap; null when the log only shows the hit went past it. */
  base: number | null;
  /** "DT_EXPLOSION" and the like. */
  damageType: string | null;
  sourceType: string | null;
  target: string | null;
}

/** What a friend looks for in relics, and the relics they would open for it. */
export interface SharedRelicPlan {
  parts: Array<{ item: string; need: number }>;
  /** Intact path of each relic, all refinements counted, best first. */
  relics: Array<{ relic: string; count: number }>;
}

interface HelloMessage {
  type: "hello";
  version: number;
}

/** The mission the sender hosts, as it stands. */
export interface MissionMessage {
  type: "mission";
  missionType: string;
  fighting: boolean;
  pace: SharedPace;
  arbitration: SharedArbitration | null;
}

/** The sender hosts no mission any more. */
interface MissionOverMessage {
  type: "mission-over";
}

interface HitsMessage {
  type: "hits";
  hits: SharedHit[];
}

/** A teammate's hits, from the host's log: it alone has the ones on enemies already dead,
 *  with their real amount. */
interface SquadHitsMessage {
  type: "squad-hits";
  player: string;
  hits: SharedHit[];
}

/** A mission the sender hosted, once it is over. */
export interface ResultMessage {
  type: "result";
  missionType: string;
  /** Before it was sent: the two PCs' clocks need not agree. */
  endedAgoSec: number;
  /** Without the sender's relics, which say nothing about anyone else's. */
  stats: MissionRunStats;
}

/** A rotation or round the mission the sender hosts has just paid. */
interface PayoutMessage {
  type: "payout";
  payout: SharedPayout;
}

/** An arbitration the sender hosted, once it is over. */
interface ArbitrationRunMessage {
  type: "arbitration-run";
  run: SharedArbiRun;
}

/** A Profit-Taker the sender hosted, once it is over. */
interface ProfitTakerRunMessage {
  type: "profit-taker-run";
  run: SharedPtRun;
}

/** The sender's relic plan; null once they stop sharing it. */
interface RelicPlanMessage {
  type: "relic-plan";
  plan: SharedRelicPlan | null;
}

export type SquadMessage =
  | MissionMessage
  | MissionOverMessage
  | HitsMessage
  | SquadHitsMessage
  | ResultMessage
  | PayoutMessage
  | ArbitrationRunMessage
  | ProfitTakerRunMessage
  | RelicPlanMessage;

/** From a later version of the app, which knows more kinds of messages. */
interface UnknownMessage {
  type: "unknown";
}

type IncomingMessage = HelloMessage | SquadMessage | UnknownMessage;

function readPace(raw: unknown): SharedPace {
  const pace = record(raw);
  return {
    kills: count(pace.kills),
    recentKpm: orNull(pace.recentKpm, rate),
    averageKpm: orNull(pace.averageKpm, rate),
  };
}

function readArbitration(raw: unknown): SharedArbitration {
  const run = record(raw);
  return {
    elapsedSec: seconds(run.elapsedSec),
    drones: count(run.drones),
    totalEnemies: count(run.totalEnemies),
    expectedVitusMean: orNull(run.expectedVitusMean, rate),
    expectedVitusStd: orNull(run.expectedVitusStd, rate),
    avgDroneIntervalSec: orNull(run.avgDroneIntervalSec, seconds),
    saturationPct: orNull(run.saturationPct, percent),
  };
}

function readHit(raw: unknown): SharedHit {
  const hit = record(raw);
  return {
    base: orNull(hit.base, (value) => numberIn(value, MAX_DAMAGE, DAMAGE_CAP)),
    damageType: orNull(hit.damageType, (value) => text(value, DAMAGE_TYPE)),
    sourceType: orNull(hit.sourceType, (value) => text(value, WEAPON)),
    // Missing from the messages of the first test versions.
    target: orNull(hit.target ?? null, (value) => text(value, TARGET)),
  };
}

function readHits(raw: unknown): SharedHit[] {
  const hits = list(raw, MAX_HITS_PER_MESSAGE, readHit);
  if (hits.length === 0) throw new InvalidMessage();
  return hits;
}

function readStats(raw: unknown): MissionRunStats {
  const stats = reviveMissionStats({ ...record(raw), relics: [], sharedBy: undefined });
  if (!stats) throw new InvalidMessage();
  count(stats.kills);
  seconds(stats.durationSec);
  if (stats.curve) {
    seconds(stats.curve.toSec);
    stats.curve.kills.forEach(count);
  }
  for (const wave of stats.waves) {
    seconds(wave.durationSec);
    orNull(wave.kills, count);
  }
  return stats;
}

function rotation(value: unknown): RewardRotation {
  const known = ROTATIONS.find((name) => name === value);
  if (!known) throw new InvalidMessage();
  return known;
}

function readMilestone(raw: unknown): NextMilestone {
  const { unit, value } = record(raw);
  const known = MILESTONE_UNITS.find((name) => name === unit);
  if (!known) throw new InvalidMessage();
  return { unit: known, value: count(value) };
}

function readPayout(raw: unknown): SharedPayout {
  const payout = record(raw);
  return {
    missionType: text(payout.missionType, MISSION_TYPE),
    completed: count(payout.completed),
    finished: rotation(payout.finished),
    next: rotation(payout.next),
    nextMilestone: orNull(payout.nextMilestone, readMilestone),
    conduits: orNull(payout.conduits, (value) => numberIn(value, MAX_CONDUITS)),
    nextByConduits: orNull(payout.nextByConduits, (value) => list(value, MAX_CONDUITS, rotation)),
  };
}

function readRelicPlan(raw: unknown): SharedRelicPlan {
  const plan = record(raw);
  return {
    parts: list(plan.parts, MAX_SHARED_PARTS, (entry) => {
      const part = record(entry);
      return { item: text(part.item, ITEM), need: count(part.need) };
    }),
    relics: list(plan.relics, MAX_SHARED_RELICS, (entry) => {
      const held = record(entry);
      return { relic: text(held.relic, ITEM), count: count(held.count) };
    }),
  };
}

function readMessage(raw: unknown): IncomingMessage {
  const message = record(raw);
  switch (message.type) {
    case "hello":
      return { type: "hello", version: count(message.version) };
    case "mission":
      if (typeof message.fighting !== "boolean") throw new InvalidMessage();
      return {
        type: "mission",
        missionType: text(message.missionType, MISSION_TYPE),
        fighting: message.fighting,
        pace: readPace(message.pace),
        arbitration: orNull(message.arbitration, readArbitration),
      };
    case "mission-over":
      return { type: "mission-over" };
    case "hits":
      return { type: "hits", hits: readHits(message.hits) };
    case "squad-hits":
      if (!isPlayerName(message.player)) throw new InvalidMessage();
      return { type: "squad-hits", player: message.player, hits: readHits(message.hits) };
    case "result":
      return {
        type: "result",
        missionType: text(message.missionType, MISSION_TYPE),
        endedAgoSec: numberIn(message.endedAgoSec, MAX_ENDED_AGO_SEC),
        stats: readStats(message.stats),
      };
    case "payout":
      return { type: "payout", payout: readPayout(message.payout) };
    case "arbitration-run":
      return { type: "arbitration-run", run: readSharedArbiRun(message.run) };
    case "profit-taker-run":
      return { type: "profit-taker-run", run: readSharedPtRun(message.run) };
    case "relic-plan":
      return { type: "relic-plan", plan: orNull(message.plan, readRelicPlan) };
    default:
      if (typeof message.type !== "string") throw new InvalidMessage();
      return { type: "unknown" };
  }
}

/** Null for anything that is not a whole, well-formed message. */
export function decodeMessage(data: Uint8Array): IncomingMessage | null {
  if (data.byteLength > MAX_MESSAGE_BYTES) return null;
  try {
    return readMessage(JSON.parse(Buffer.from(data).toString("utf8")));
  } catch {
    return null;
  }
}

export function encodeMessage(message: HelloMessage | SquadMessage): Buffer {
  return Buffer.from(JSON.stringify(message), "utf8");
}

/** A hit as another app will take it: a field it would refuse is left out, not sent. */
export function toSharedHit(hit: SharedHit): SharedHit {
  const { base, damageType, sourceType, target } = hit;
  return {
    base: base !== null && base >= DAMAGE_CAP && base <= MAX_DAMAGE ? base : null,
    damageType: damageType && DAMAGE_TYPE.test(damageType) ? damageType : null,
    sourceType: sourceType && WEAPON.test(sourceType) ? sourceType : null,
    target: target && TARGET.test(target) ? target : null,
  };
}
