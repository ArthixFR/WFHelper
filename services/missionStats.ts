import { EeUptimeTracker } from "./eeUptime";
import { withScope } from "./logger";
import type { LiveMission } from "./killPace";
import { attachStats, type FinishedMissionStats } from "./missionRewardsHistory";
import { createMissionStatsParser } from "./missionStatsParser";

const log = withScope("missionStats");

/** Finished missions whose rewards are not recorded yet. */
const MAX_WAITING = 10;

const parser = createMissionStatsParser();
const uptime = new EeUptimeTracker();
let waiting: FinishedMissionStats[] = [];

export function reset(): void {
  onLogReset();
  waiting = [];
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
  if (!parsed || !record) return false;
  const run: FinishedMissionStats = { ...parsed, endedAt: now - staleMs };
  const { durationSec, kills, waves } = run.stats;
  log.info(
    `[MissionStats] ${run.missionType}: ${durationSec} s, ` +
      `${kills === null ? "no spawn data (not host)" : `${kills} kills`}, ${waves.length} wave(s)`,
  );
  if (attachStats(run)) return true;
  waiting = [...waiting, run].slice(-MAX_WAITING);
  return false;
}

/** Rewards recorded after their mission's end line was read. */
export function onSummaryRecorded(): void {
  waiting = waiting.filter((run) => !attachStats(run));
}
