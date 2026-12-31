import { EeUptimeTracker } from "./eeUptime";
import { withScope } from "./logger";
import type { MissionRunStats } from "../config/shared/missionStatsTypes";
import type { LiveMission } from "./killPace";
import { attachStats, completeStats, type FinishedMissionStats } from "./missionRewardsHistory";
import { createMissionStatsParser } from "./missionStatsParser";

const log = withScope("missionStats");

/** Finished missions whose rewards are not recorded yet. */
const MAX_WAITING = 10;
/** A squad's mission ends for all at once, give or take the delay of each log. */
const SAME_END_MS = 45_000;

/** What the app of the friend who hosted made of a mission. */
export interface SharedMissionStats {
  missionType: string;
  /** On this PC's clock. */
  endedAt: number;
  stats: MissionRunStats;
  from: string;
}

const parser = createMissionStatsParser();
const uptime = new EeUptimeTracker();
let waiting: FinishedMissionStats[] = [];
/** Shared before this player's own log came to the end of that mission. */
let early: SharedMissionStats | null = null;
let onFinished: ((run: FinishedMissionStats) => void) | null = null;

export function reset(): void {
  onLogReset();
  waiting = [];
  early = null;
}

/** Hears of every finished mission, recorded or not. */
export function setFinishedListener(listener: (run: FinishedMissionStats) => void): void {
  onFinished = listener;
}

function lacks(run: Omit<FinishedMissionStats, "node">, shared: SharedMissionStats): boolean {
  return (
    run.stats.kills === null &&
    run.missionType === shared.missionType &&
    Math.abs(run.endedAt - shared.endedAt) <= SAME_END_MS
  );
}

/** The host's log has all this player's has and more, but relics are each player's own. */
function withShared(own: MissionRunStats, { stats, from }: SharedMissionStats): MissionRunStats {
  return { ...stats, relics: own.relics, sharedBy: from };
}

/** True when it went to a mission already recorded; else it waits for that mission's end. */
export function addSharedStats(shared: SharedMissionStats): boolean {
  const run = waiting.find((candidate) => lacks(candidate, shared));
  if (run) {
    run.stats = withShared(run.stats, shared);
    return false;
  }
  const recorded = completeStats(
    (candidate) => lacks(candidate, shared),
    (own) => withShared(own, shared),
  );
  if (!recorded) early = shared;
  return recorded;
}

/** The game restarted, so the mission it was in is over without an end line. */
export function onLogReset(): void {
  parser.reset();
  uptime.reset();
}

/** The mission going on, for the live KPM; null between two. */
export function liveMission(): LiveMission | null {
  return parser.live();
}

/** Takes file lines alone: they are complete and in order, and DBWIN repeats them.
 *  The file trails the game by up to 26 s, so the rewards are usually recorded first.
 *  True when a recorded mission just got its stats, which only happens with `record`:
 *  the live KPM needs the lines even while the mission history is off. */
export function processFileLine(line: string, record: boolean): boolean {
  const now = Date.now();
  const staleMs = uptime.observe(line, now);
  const parsed = parser.feedLine(line);
  if (!parsed) return false;
  const run: FinishedMissionStats = { ...parsed, endedAt: now - staleMs };
  if (early && lacks(run, early)) {
    run.stats = withShared(run.stats, early);
    early = null;
  }
  onFinished?.(run);
  if (!record) return false;
  const { durationSec, kills, waves } = run.stats;
  log.info(
    `[MissionStats] ${run.missionType}: ${durationSec} s, ` +
      `${kills === null ? "no spawn data (not host)" : `${kills} kills`}, ${waves.length} wave(s)` +
      (run.stats.sharedBy ? `, shared by ${run.stats.sharedBy}` : ""),
  );
  if (attachStats(run)) return true;
  waiting = [...waiting, run].slice(-MAX_WAITING);
  return false;
}

/** Rewards recorded after their mission's end line was read. */
export function onSummaryRecorded(): void {
  waiting = waiting.filter((run) => !attachStats(run));
}
