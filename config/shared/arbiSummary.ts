import type {
  ArbiLiveStats,
  ArbiMissionType,
  ArbiRunEndReason,
  ArbiRunRecord,
  ArbiRunStats,
} from "./arbiTypes";
import { arbiTierFor, type ArbiTier, type ArbiTierMap } from "./arbiTiers";

/** Compact payload for the summary overlay, after a run or while it goes on. */
export interface ArbiSummaryPayload {
  /** True while the run is still going; the record does not exist yet. */
  live: boolean;
  /** Empty while live. */
  id: string;
  node: string;
  /** Community tier of the node; null when the node or the tier list is unknown. */
  tier: ArbiTier | null;
  missionType: ArbiMissionType;
  missionTypeRaw: string | null;
  durationSec: number;
  rotations: number;
  drones: number;
  totalEnemies: number;
  /** Null while live outside the modes the Vitus model covers. */
  expectedVitusMean: number | null;
  expectedVitusStd: number | null;
  vitusActual: number | null;
  expectedVitusPerMin: number | null;
  killsPerMin: number | null;
  killsPerDrone: number | null;
  avgDroneIntervalSec: number | null;
  players: string[];
  squadSize: number | null;
  /** Null while live. */
  endReason: ArbiRunEndReason | null;
  /** Live card only: whether the interaction hotkey unlocked it, and that hotkey. */
  interaction?: { interactive: boolean; hotkey: string };
  /** Live card only: kills per minute over the last minute; null while unknown. */
  recentKpm?: number | null;
  /** The friend whose app shares these figures; null for the player's own. */
  via?: string | null;
  /** Percent of sampled combat time with 15+ enemies alive (0-100); null when unknown. */
  pctTimeAt15Plus: number | null;
}

/** What the live analysis tab gets every refresh. */
export interface ArbiLiveTabPayload {
  overview: ArbiSummaryPayload;
  /** The charts' stats; null outside the modes that have them. */
  stats: ArbiRunStats | null;
}

const HIGH_SATURATION_MIN_COUNT = 15;

function finiteNonnegative(value: number | null): number | null {
  return value !== null && Number.isFinite(value) && value >= 0 ? value : null;
}

function squadNames(players: readonly string[]): string[] {
  return [...new Set(players.map((name) => name.trim()).filter(Boolean))]
    .slice(0, 4)
    .map((name) => name.slice(0, 64));
}

/** Live counterpart of the summary; null for a client, whose log has no AI data. */
export function buildArbiLivePayload(
  live: ArbiLiveStats,
  tiers: ArbiTierMap | null = null,
): ArbiSummaryPayload | null {
  if (!live.hostTelemetry) return null;
  const minutes = live.elapsedSec / 60;
  const perMinute = (value: number | null): number | null =>
    value !== null && minutes > 0 ? finiteNonnegative(value / minutes) : null;
  const players = squadNames(live.players);
  return {
    live: true,
    id: "",
    node: live.node,
    tier: arbiTierFor(tiers, live.solNode),
    missionType: live.missionType,
    missionTypeRaw: live.missionTypeRaw,
    durationSec: live.elapsedSec,
    rotations: live.rotations,
    drones: live.drones,
    totalEnemies: live.totalEnemies,
    expectedVitusMean: finiteNonnegative(live.expectedVitusMean),
    expectedVitusStd: finiteNonnegative(live.expectedVitusStd),
    vitusActual: null,
    expectedVitusPerMin: perMinute(live.expectedVitusMean),
    killsPerMin: perMinute(live.totalEnemies),
    killsPerDrone: live.drones > 0 ? finiteNonnegative(live.totalEnemies / live.drones) : null,
    avgDroneIntervalSec: finiteNonnegative(live.avgDroneIntervalSec),
    players,
    squadSize: players.length || null,
    endReason: null,
    pctTimeAt15Plus: live.saturationPct === null ? null : Math.round(live.saturationPct * 10) / 10,
  };
}

/** Returns an overlay payload only for eligible completed live runs. */
export function buildArbiSummaryPayload(
  run: ArbiRunRecord,
  tiers: ArbiTierMap | null = null,
): ArbiSummaryPayload | null {
  if (run.source !== "live") return null;
  if (run.rotations < 2) return null;
  if (run.endReason !== "mission-end" && run.endReason !== "aborted") return null;
  const stats = run.stats;
  if (!stats) return null;

  const pct = stats.saturationBuckets
    .filter((bucket) => bucket.minCount >= HIGH_SATURATION_MIN_COUNT)
    .reduce((sum, bucket) => sum + bucket.pct, 0);
  const duration = finiteNonnegative(run.durationSec);
  const perMinute = (value: number): number | null =>
    duration && finiteNonnegative(value) !== null
      ? finiteNonnegative((value / duration) * 60)
      : null;
  const players = squadNames(run.players ?? []);

  return {
    live: false,
    id: run.id,
    node: run.node,
    tier: arbiTierFor(tiers, run.solNode),
    missionType: run.missionType,
    missionTypeRaw: run.missionTypeRaw ?? null,
    durationSec: run.durationSec,
    rotations: run.rotations,
    drones: run.drones,
    totalEnemies: run.totalEnemies,
    expectedVitusMean: stats.expectedVitusMean,
    expectedVitusStd: stats.expectedVitusStd,
    vitusActual: finiteNonnegative(run.vitusActual),
    expectedVitusPerMin: perMinute(stats.expectedVitusMean),
    killsPerMin: perMinute(run.totalEnemies),
    killsPerDrone:
      run.drones > 0 && finiteNonnegative(run.drones) !== null
        ? finiteNonnegative(run.totalEnemies / run.drones)
        : null,
    avgDroneIntervalSec: finiteNonnegative(stats.avgDroneIntervalSec),
    players,
    squadSize: players.length || null,
    endReason: run.endReason,
    via: run.sharedBy ?? null,
    pctTimeAt15Plus: Math.round(pct * 10) / 10,
  };
}
