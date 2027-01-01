import { MISSION_STATS_MAX_RELICS, type MissionPause } from "../config/shared/missionStatsTypes";

// An endless fissure stands still while the squad picks a reward and then its next relic, for
// 20 to 40 s. A fissure with a single relic runs on behind its reward screen, without this line.
const PAUSED = /ProjectionRewardChoice\.lua: Pause countdown done/;
const SCREEN_CLOSED = /ProjectionRewardChoice\.lua: Relic reward screen shut down/;
const NEXT_SCREEN = /Created \/Lotus\/Interface\/(?:ThemedProjectionManager|DefenseReward)\.swf/;
/** The next screen follows within half a second; past this, the game is running again. */
const NEXT_SCREEN_SEC = 2;

/** Follows the pauses of a mission, on the log's clock. */
export function createMissionPauses() {
  const pauses: MissionPause[] = [];

  function feedLine(line: string, t: number): void {
    const last = pauses[pauses.length - 1];
    const paused = last?.toSec === Infinity;
    if (PAUSED.test(line)) {
      if (paused || pauses.length >= MISSION_STATS_MAX_RELICS) return;
      pauses.push({ fromSec: t, toSec: Infinity });
    } else if (paused && SCREEN_CLOSED.test(line)) {
      last.toSec = t;
    } else if (last && t - last.toSec <= NEXT_SCREEN_SEC && NEXT_SCREEN.test(line)) {
      last.toSec = Infinity;
    }
  }

  /** Nothing spawns in a pause, and the first spawn comes a second before the last screen
   *  closes. */
  function spawned(t: number): void {
    const last = pauses[pauses.length - 1];
    if (last?.toSec === Infinity && t > last.fromSec) last.toSec = t;
  }

  return { feedLine, spawned, all: (): readonly MissionPause[] => pauses };
}
