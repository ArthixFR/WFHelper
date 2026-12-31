// A finished Profit-Taker run as the friend who hosted it shares it. There is one orb, so
// apart from the time of day it is the same run for the whole squad.

import type {
  PtLeg,
  PtLegBreak,
  PtPhase,
  PtRunEndReason,
  PtRunRecord,
  PtShieldChange,
} from "../config/shared/profitTakerTypes";
import { InvalidMessage, list, record, seconds, text } from "./squadFields";

const LEGS: readonly PtLeg[] = ["frontLeft", "frontRight", "backLeft", "backRight"];
const END_REASONS: readonly PtRunEndReason[] = [
  "completed",
  "aborted",
  "mission-end",
  "new-run",
  "log-truncated",
  "app-quit",
  "inactivity",
  "imported",
];
const PHASES = [1, 2, 3, 4] as const;
const ELEMENT = /^[a-z_]{1,32}$/;
/** Names of other platforms can hold more than this app's own friend codes allow. */
const PLAYER = /^[^\p{C}<>]{1,64}$/u;
/** A bugged log can repeat the last one. */
const MAX_PHASES = 8;
const MAX_CHANGES = 500;
const MAX_PLAYERS = 4;

export type SharedPtRun = Omit<
  PtRunRecord,
  | "id"
  | "startedAt"
  | "endedAt"
  | "logFile"
  | "logSizeBytes"
  | "source"
  | "tags"
  | "notes"
  | "duplicateOf"
  | "sharedBy"
> & { players: string[] };

function oneOf<T>(value: unknown, known: readonly T[]): T {
  const found = known.find((entry) => entry === value);
  if (found === undefined) throw new InvalidMessage();
  return found;
}

function flag(value: unknown): boolean {
  if (typeof value !== "boolean") throw new InvalidMessage();
  return value;
}

function readShield(raw: unknown): PtShieldChange {
  const shield = record(raw);
  return { element: text(shield.element, ELEMENT), seconds: seconds(shield.seconds) };
}

function readLeg(raw: unknown): PtLegBreak {
  const broken = record(raw);
  return { leg: oneOf(broken.leg, LEGS), seconds: seconds(broken.seconds) };
}

function readTimes(raw: Record<string, unknown>) {
  return {
    shieldSec: seconds(raw.shieldSec),
    legSec: seconds(raw.legSec),
    bodySec: seconds(raw.bodySec),
    pylonSec: seconds(raw.pylonSec),
  };
}

function readPhase(raw: unknown): PtPhase {
  const phase = record(raw);
  return {
    index: oneOf(phase.index, PHASES),
    totalSec: seconds(phase.totalSec),
    ...readTimes(phase),
    shields: list(phase.shields, MAX_CHANGES, readShield),
    legs: list(phase.legs, MAX_CHANGES, readLeg),
  };
}

/** Throws for anything but a whole, well-formed run. */
export function readSharedPtRun(raw: unknown): SharedPtRun {
  const run = record(raw);
  const phases = list(run.phases, MAX_PHASES, readPhase);
  if (phases.length === 0) throw new InvalidMessage();
  return {
    durationSec: seconds(run.durationSec),
    flightSec: seconds(run.flightSec),
    ...readTimes(run),
    phases,
    players: list(run.players, MAX_PLAYERS, (value) => text(value, PLAYER)),
    complete: flag(run.complete),
    bugged: flag(run.bugged),
    aborted: flag(run.aborted),
    ...(run.hostMigration === true ? { hostMigration: true as const } : {}),
    ...(run.flightUnreliable === true ? { flightUnreliable: true as const } : {}),
    endReason: oneOf(run.endReason, END_REASONS),
  };
}

/** What to share of a run this player hosted; null for one a friend's app would refuse. */
export function toSharedPtRun(run: PtRunRecord): SharedPtRun | null {
  const players = (run.players ?? []).filter((name) => PLAYER.test(name)).slice(0, MAX_PLAYERS);
  try {
    return readSharedPtRun({ ...run, players });
  } catch {
    return null;
  }
}
