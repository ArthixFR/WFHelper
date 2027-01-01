import type { MissionPause } from "./missionStatsTypes";

/** Seconds of a stretch the game stood still for. */
export function pausedSecIn(
  pauses: readonly MissionPause[],
  fromSec: number,
  toSec: number,
): number {
  return pauses.reduce(
    (sum, pause) =>
      sum + Math.max(0, Math.min(toSec, pause.toSec) - Math.max(fromSec, pause.fromSec)),
    0,
  );
}
