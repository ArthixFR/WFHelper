// A finished arbitration as the friend who hosted it shares it: everything a client's log
// cannot tell. The node's name, the squad and the times of day stay the player's own.

import {
  ARBI_EARLY_WAVE_CAP,
  type ArbiInterval,
  type ArbiMissionType,
  type ArbiRunRecord,
  type ArbiRunStats,
  type ArbiSaturationBucket,
  type ArbiSpawnPoint,
  type ArbiWaveEntry,
} from "../config/shared/arbiTypes";
import {
  count,
  InvalidMessage,
  list,
  numberIn,
  orNull,
  percent,
  rate,
  record,
  seconds,
  text,
} from "./squadFields";

const MISSION_TYPES: readonly ArbiMissionType[] = [
  "defense",
  "interception",
  "disruption",
  "other",
];
const RAW_TYPE = /^MT_[A-Z0-9_]{1,40}$/;
const NODE_ID = /^[A-Za-z]{1,40}\d{1,6}$/;
/** "15-17", and "30+" for the last one. */
const BUCKET_LABEL = /^\d{1,3}(?:-\d{1,3}|\+)$/;
const SPAWN_POINT = /^[\w/.:-]{1,200}$/;
const MAX_DRONES = 20_000;
const MAX_ENTRIES = 5_000;
const MAX_SPAWN_POINTS = 300;
const MAX_COORDINATE = 1_000_000;

export type SharedArbiRun = Pick<
  ArbiRunRecord,
  "missionType" | "durationSec" | "rotations" | "drones" | "totalEnemies" | "stats"
> & { missionTypeRaw: string | null; solNode: string | null };

function readInterval(raw: unknown): ArbiInterval {
  const { start, end } = record(raw);
  return { start: seconds(start), end: seconds(end) };
}

function readBucket(raw: unknown): ArbiSaturationBucket {
  const bucket = record(raw);
  return {
    minCount: count(bucket.minCount),
    label: text(bucket.label, BUCKET_LABEL),
    seconds: seconds(bucket.seconds),
    pct: percent(bucket.pct),
  };
}

function readWave(raw: unknown): ArbiWaveEntry {
  const { index, durationSec, saturationPct } = record(raw);
  return {
    index: count(index),
    durationSec: seconds(durationSec),
    ...(saturationPct === undefined ? {} : { saturationPct: percent(saturationPct) }),
  };
}

function readSpawnPoint(raw: unknown): ArbiSpawnPoint {
  const point = record(raw);
  const coordinate = (value: unknown): number => numberIn(value, MAX_COORDINATE, -MAX_COORDINATE);
  return {
    id: text(point.id, SPAWN_POINT),
    x: coordinate(point.x),
    y: coordinate(point.y),
    z: coordinate(point.z),
    count: count(point.count),
    ...(point.early === undefined ? {} : { early: list(point.early, ARBI_EARLY_WAVE_CAP, count) }),
  };
}

function readStats(raw: unknown): ArbiRunStats {
  const stats = record(raw);
  const intervals = (value: unknown): ArbiInterval[] =>
    list(value ?? [], MAX_ENTRIES, readInterval);
  return {
    killsPerDrone: rate(stats.killsPerDrone),
    avgDroneIntervalSec: orNull(stats.avgDroneIntervalSec, seconds),
    expectedVitusMean: rate(stats.expectedVitusMean),
    expectedVitusStd: rate(stats.expectedVitusStd),
    vitusPerMin: rate(stats.vitusPerMin),
    wavesPerRotation: count(stats.wavesPerRotation),
    droneTimestamps: list(stats.droneTimestamps, MAX_DRONES, seconds),
    rewardTimestamps: list(stats.rewardTimestamps, MAX_ENTRIES, seconds),
    preciseStartSec: orNull(stats.preciseStartSec, seconds),
    lastActivitySec: seconds(stats.lastActivitySec),
    saturationBuckets: list(stats.saturationBuckets, MAX_ENTRIES, readBucket),
    waves: orNull(stats.waves, (value) => list(value, MAX_ENTRIES, readWave)),
    pauseIntervals: intervals(stats.pauseIntervals),
    idleIntervals: intervals(stats.idleIntervals),
    rotationSaturationPct: list(stats.rotationSaturationPct ?? [], MAX_ENTRIES, percent),
    spawnPoints: list(stats.spawnPoints ?? [], MAX_SPAWN_POINTS, readSpawnPoint),
    ...(stats.spawnDataVersion === undefined
      ? {}
      : { spawnDataVersion: count(stats.spawnDataVersion) }),
  };
}

/** Throws for anything but a whole, well-formed run. */
export function readSharedArbiRun(raw: unknown): SharedArbiRun {
  const run = record(raw);
  const missionType = MISSION_TYPES.find((known) => known === run.missionType);
  if (!missionType) throw new InvalidMessage();
  return {
    missionType,
    missionTypeRaw: orNull(run.missionTypeRaw, (value) => text(value, RAW_TYPE)),
    solNode: orNull(run.solNode, (value) => text(value, NODE_ID)),
    durationSec: seconds(run.durationSec),
    rotations: count(run.rotations),
    drones: count(run.drones),
    totalEnemies: count(run.totalEnemies),
    stats: orNull(run.stats, readStats),
  };
}

/** What to share of a run this player hosted; null for one a friend's app would refuse. */
export function toSharedArbiRun(run: ArbiRunRecord): SharedArbiRun | null {
  try {
    return readSharedArbiRun({
      ...run,
      missionTypeRaw: run.missionTypeRaw ?? null,
      solNode: run.solNode ?? null,
    });
  } catch {
    return null;
  }
}
