import type { ArbiRunRecord } from "../config/shared/arbiTypes";
import type { MissionRewardSummary } from "../config/shared/missionRewardsTypes";

/** Vitus Essence's inventory type. */
export const VITUS_UNIQUE_NAME = "/Lotus/Types/Items/MiscItems/Elitium";

/** A run's end is rebuilt from game time and a reward's end from the EE.log line's
 * wall time; both name the same end line, so they sit seconds apart. Two
 * arbitrations on one node never end this close together. */
const END_MATCH_MS = 2 * 60_000;

/** Vitus a single mission's rewards hold; null when they cannot stand for one run. */
export function vitusFromSummary(summary: MissionRewardSummary): number | null {
  // A carried read sums several missions, so its Vitus belongs to none of them alone.
  if (summary.missionCount !== 1) return null;
  const count = summary.items
    .filter((item) => item.uniqueName === VITUS_UNIQUE_NAME)
    .reduce((sum, item) => sum + item.count, 0);
  // Every arbitration rotation pays Vitus, and runs under two rotations are never
  // saved, so none at all means the read missed the mission's rewards.
  return count > 0 ? count : null;
}

function sameMission(run: ArbiRunRecord, summary: MissionRewardSummary): boolean {
  if (!run.solNode || summary.node !== `${run.solNode}_EliteAlert`) return false;
  if (run.missionTypeRaw && summary.missionType && run.missionTypeRaw !== summary.missionType) {
    return false;
  }
  return Math.abs(run.endedAt - summary.endedAt) <= END_MATCH_MS;
}

/** The live run these rewards were read for, or null when none matches. */
export function findRunForSummary(
  runs: readonly ArbiRunRecord[],
  summary: MissionRewardSummary,
): ArbiRunRecord | null {
  let best: ArbiRunRecord | null = null;
  for (const run of runs) {
    if (run.source !== "live" || !sameMission(run, summary)) continue;
    if (
      !best ||
      Math.abs(run.endedAt - summary.endedAt) < Math.abs(best.endedAt - summary.endedAt)
    ) {
      best = run;
    }
  }
  return best;
}
