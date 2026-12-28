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

export interface MissionPhase {
  /** The step that ends it, or the way out after the last one. */
  key: MissionStepKey | "extraction";
  index?: number | undefined;
  fromSec: number;
  toSec: number;
}

/** The mission cut at its objective steps; empty when the log named none. */
export function missionPhases(stats: MissionRunStats): MissionPhase[] {
  if (stats.steps.length === 0 || stats.durationSec <= 0) return [];
  let fromSec = 0;
  return [
    ...stats.steps.map((step) => ({ key: step.key, index: step.index, toSec: step.atSec })),
    { key: "extraction" as const, index: undefined, toSec: stats.durationSec },
  ].map(({ key, index, toSec }) => {
    const phase = {
      key,
      ...(index === undefined ? {} : { index }),
      fromSec,
      toSec: Math.max(fromSec, toSec),
    };
    fromSec = phase.toSec;
    return phase;
  });
}

export function killsPerMinute(kills: number | null, seconds: number): number | null {
  return kills === null || seconds <= 0 ? null : (kills * 60) / seconds;
}

/** The kill curve as rates. A short last bucket joins the one before it, since a
 *  second or two would read as a spike or a stall. */
export function missionRatePoints(stats: MissionRunStats): MissionRate[] {
  const { curve } = stats;
  if (!curve) return [];
  const spans = curve.kills.map((kills, i) => ({
    fromSec: curve.fromSec + i * curve.bucketSec,
    toSec: Math.min(curve.toSec, curve.fromSec + (i + 1) * curve.bucketSec),
    kills,
  }));
  const last = spans[spans.length - 1];
  const previous = spans[spans.length - 2];
  if (last && previous && last.toSec - last.fromSec < curve.bucketSec / 2) {
    previous.toSec = last.toSec;
    previous.kills += last.kills;
    spans.pop();
  }
  return spans.map((span) => ({
    ...span,
    perMinute: killsPerMinute(span.kills, span.toSec - span.fromSec) ?? 0,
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

/** Tenths matter on a wave of twenty seconds, not on one of two minutes. */
export function waveTimeLabel(seconds: number, code: string): string {
  if (seconds >= 60) return formatClock(seconds);
  return `${seconds.toLocaleString(code, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
}
