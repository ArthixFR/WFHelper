import { pausedSecIn } from "../config/shared/missionPauses";
import type { MissionPause } from "../config/shared/missionStatsTypes";

export interface KillSample {
  t: number;
  kills: number;
}

interface KillPace {
  kills: number;
  /** Over the last minute of play; null at the start and once the readings are older than
   *  that. */
  recentKpm: number | null;
  /** Over the whole mission so far, as the mission history counts it. */
  averageKpm: number | null;
}

/** A mission still going on, as far as the log has been read. */
export interface LiveMission {
  /** Tells this mission from the one before. */
  id: number;
  missionType: string;
  /** Null for a client, whose log has no spawns. */
  pace: KillPace | null;
  /** The squad is there to kill, so its pace is worth a look. */
  fighting: boolean;
}

const WINDOW_SEC = 60;
/** A shorter span turns a single burst into a pace nobody keeps. */
const MIN_SPAN_SEC = 10;

/** The modes where killing is the point, or what the squad does while it waits. */
const FIGHTING_MODES: ReadonlySet<string> = new Set([
  "MT_ALCHEMY",
  "MT_ARMAGEDDON",
  "MT_ARTIFACT",
  "MT_CORRUPTION",
  "MT_DEFENSE",
  "MT_ENDLESS_DUVIRI",
  "MT_ENDLESS_EXTERMINATION",
  "MT_EXCAVATE",
  "MT_EXTERMINATION",
  "MT_MAYHEM",
  "MT_MOBILE_DEFENSE",
  "MT_PURIFY",
  "MT_RACKET",
  "MT_SURVIVAL",
  "MT_TERRITORY",
  "MT_VOID_CASCADE",
]);

/** `inCell` is the stretch of a Netracell where the kills charge its door. */
export function isFighting(missionType: string, inCell: boolean): boolean {
  return missionType === "MT_VAULTS" ? inCell : FIGHTING_MODES.has(missionType);
}

/** Kills so far at a time, evened out between the two readings around it. */
export function killsAt(samples: readonly KillSample[], t: number): number {
  let lo = 0;
  let hi = samples.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= t) lo = mid + 1;
    else hi = mid;
  }
  if (lo === 0) return samples[0].kills;
  const before = samples[lo - 1];
  if (lo === samples.length) return before.kills;
  const after = samples[lo];
  const share = (t - before.t) / (after.t - before.t);
  return Math.round(before.kills + (after.kills - before.kills) * share);
}

function perMinute(kills: number, seconds: number): number | null {
  return seconds >= MIN_SPAN_SEC ? (kills / seconds) * 60 : null;
}

/** When the game had run for `seconds` less than at `t`. */
function playedBefore(t: number, seconds: number, pauses: readonly MissionPause[]): number {
  let from = t - seconds;
  for (let i = pauses.length - 1; i >= 0 && pauses[i].toSec > from; i -= 1) {
    from -= pausedSecIn([pauses[i]], -Infinity, t);
  }
  return from;
}

/** The pace at `nowSec` on the log's clock, without the pauses. The last minute ends on the
 *  last reading: a kill only shows at the next spawn, so counting on would read every lull
 *  as a slower squad. */
export function killPaceAt(
  samples: readonly KillSample[],
  startSec: number,
  nowSec: number,
  pauses: readonly MissionPause[] = [],
): KillPace | null {
  const last = samples[samples.length - 1];
  if (!last) return null;
  const played = (from: number, to: number) => to - from - pausedSecIn(pauses, from, to);
  const from = Math.max(samples[0].t, playedBefore(last.t, WINDOW_SEC, pauses));
  const current = played(last.t, nowSec) <= WINDOW_SEC;
  return {
    kills: last.kills,
    recentKpm: current
      ? perMinute(last.kills - killsAt(samples, from), played(from, last.t))
      : null,
    averageKpm: perMinute(last.kills, played(startSec, Math.max(nowSec, last.t))),
  };
}
