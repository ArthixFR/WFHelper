import { pausedSecIn } from "../../config/shared/missionPauses.js";
import type {
  MissionRunStats,
  MissionStepKey,
  MissionWaveStats,
} from "../../config/shared/missionStatsTypes.js";
import { formatClock } from "./arbi/arbiChartData.js";

interface MissionRate {
  fromSec: number;
  toSec: number;
  kills: number;
  perMinute: number;
}

interface MissionZone {
  index: number;
  fromSec: number;
  toSec: number;
  durationSec: number;
  kills: number;
  perMinute: number;
  /** Its rate next to the best zone's, from 0 to 1. */
  share: number;
}

export interface MissionPhase {
  /** The step that ends it, or the way out after the last one. */
  key: Exclude<MissionStepKey, "exterminate-started"> | "extraction";
  index?: number | undefined;
  fromSec: number;
  toSec: number;
}

/** The mission cut at its objective steps; empty when the log named none. */
export function missionPhases(stats: MissionRunStats): MissionPhase[] {
  if (stats.steps.length === 0 || stats.durationSec <= 0) return [];
  let fromSec = 0;
  const ends = stats.steps.flatMap(({ key, index, atSec }) =>
    key === "exterminate-started" ? [] : [{ key, index, toSec: atSec }],
  );
  // The log need not say when a late extermination ends, which then runs to the way out.
  const exterminating =
    ends.length < stats.steps.length && !ends.some((end) => end.key === "exterminated");
  const last = exterminating ? ("exterminated" as const) : ("extraction" as const);
  return [...ends, { key: last, index: undefined, toSec: stats.durationSec }].map(
    ({ key, index, toSec }) => {
      const phase = {
        key,
        ...(index === undefined ? {} : { index }),
        fromSec,
        toSec: Math.max(fromSec, toSec),
      };
      fromSec = phase.toSec;
      return phase;
    },
  );
}

export function killsPerMinute(kills: number | null, seconds: number): number | null {
  return kills === null || seconds <= 0 ? null : (kills * 60) / seconds;
}

/** Seconds of play in a stretch of the mission, without its pauses. */
export function playedSec(stats: MissionRunStats, fromSec: number, toSec: number): number {
  return toSec - fromSec - pausedSecIn(stats.pauses ?? [], fromSec, toSec);
}

/** The kill curve as rates. A bucket cut short, by the end or by a pause, joins the one
 *  before it, since a second or two would read as a spike or a stall. */
export function missionRatePoints(stats: MissionRunStats): MissionRate[] {
  const { curve } = stats;
  if (!curve) return [];
  const spans: Omit<MissionRate, "perMinute">[] = [];
  curve.kills.forEach((kills, i) => {
    const fromSec = curve.fromSec + i * curve.bucketSec;
    const toSec = Math.min(curve.toSec, fromSec + curve.bucketSec);
    const previous = spans[spans.length - 1];
    if (previous && playedSec(stats, fromSec, toSec) < curve.bucketSec / 2) {
      previous.toSec = toSec;
      previous.kills += kills;
    } else {
      spans.push({ fromSec, toSec, kills });
    }
  });
  return spans.map((span) => ({
    ...span,
    perMinute: killsPerMinute(span.kills, playedSec(stats, span.fromSec, span.toSec)) ?? 0,
  }));
}

export function averageWaveSec(waves: readonly MissionWaveStats[]): number | null {
  if (waves.length === 0) return null;
  return waves.reduce((sum, wave) => sum + wave.durationSec, 0) / waves.length;
}

export function slowestWave(waves: readonly MissionWaveStats[]): MissionWaveStats | null {
  return waves.reduce<MissionWaveStats | null>(
    (slowest, wave) => (slowest && slowest.durationSec >= wave.durationSec ? slowest : wave),
    null,
  );
}

/** Kills per wave on average and the wave with the fewest; null when one has no count. */
export function waveKills(
  waves: readonly MissionWaveStats[],
): { average: number; fewest: { index: number; kills: number } } | null {
  const counted = waves.flatMap(({ index, kills }) => (kills === null ? [] : [{ index, kills }]));
  if (counted.length === 0 || counted.length < waves.length) return null;
  return {
    average: counted.reduce((sum, wave) => sum + wave.kills, 0) / counted.length,
    fewest: counted.reduce((least, wave) => (wave.kills < least.kills ? wave : least)),
  };
}

/** The zones to mark on the kill curve, cut to its span; none from before their start was
 *  kept, or without a count. */
export function missionZones(stats: MissionRunStats): MissionZone[] {
  const { curve } = stats;
  if (!curve || stats.objectives[0]?.key !== "zones") return [];
  const zones = stats.waves.flatMap(({ index, startSec, durationSec, kills }) => {
    const perMinute = killsPerMinute(kills, durationSec);
    if (startSec === undefined || kills === null || perMinute === null) return [];
    const fromSec = Math.max(curve.fromSec, startSec);
    const toSec = Math.min(curve.toSec, startSec + durationSec);
    return toSec > fromSec ? [{ index, fromSec, toSec, durationSec, kills, perMinute }] : [];
  });
  const best = Math.max(...zones.map((zone) => zone.perMinute));
  return zones.map((zone) => ({ ...zone, share: best > 0 ? zone.perMinute / best : 0 }));
}

/** Tenths matter on a wave of twenty seconds, not on one of two minutes. */
export function waveTimeLabel(seconds: number, code: string): string {
  if (seconds >= 60) return formatClock(seconds);
  return `${seconds.toLocaleString(code, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
}
