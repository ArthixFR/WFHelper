import {
  MISSION_CURVE_MAX_BUCKETS,
  MISSION_OBJECTIVE_KEYS,
  MISSION_STATS_MAX_RELICS,
  MISSION_STATS_MAX_WAVES,
  MISSION_STEP_KEYS,
  type MissionKillCurve,
  type MissionObjective,
  type MissionPause,
  type MissionRelic,
  type MissionRunStats,
  type MissionStep,
  type MissionWaveStats,
} from "../config/shared/missionStatsTypes";
import { asRecord } from "../config/shared/objectValidation";

const MAX_ITEM_CHARS = 256;
const MAX_STEPS = 100;
const MAX_PLAYER_CHARS = 64;

function isAmount(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isCount(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0;
}

function reviveCurve(raw: unknown): MissionKillCurve | null {
  const record = asRecord(raw);
  if (!record) return null;
  const { fromSec, toSec, bucketSec, kills } = record;
  if (!isAmount(fromSec) || !isAmount(toSec) || toSec <= fromSec) return null;
  if (!isAmount(bucketSec) || bucketSec === 0) return null;
  if (!Array.isArray(kills) || kills.length === 0) return null;
  if (kills.length > MISSION_CURVE_MAX_BUCKETS || !kills.every(isCount)) return null;
  return { fromSec, toSec, bucketSec, kills };
}

function reviveWave(raw: unknown): MissionWaveStats | null {
  const record = asRecord(raw);
  if (!record) return null;
  const { index, startSec, durationSec, kills } = record;
  if (!isCount(index) || !isAmount(durationSec)) return null;
  if (kills !== null && !isCount(kills)) return null;
  return { index, ...(isAmount(startSec) ? { startSec } : {}), durationSec, kills };
}

function reviveStep(raw: unknown): MissionStep | null {
  const record = asRecord(raw);
  const key = MISSION_STEP_KEYS.find((known) => known === record?.key);
  if (!record || !key || !isAmount(record.atSec)) return null;
  const { atSec, index } = record;
  return { key, atSec, ...(isCount(index) ? { index } : {}) };
}

function reviveObjectives(raw: unknown): MissionObjective[] {
  if (!Array.isArray(raw)) return [];
  const objectives: MissionObjective[] = [];
  for (const entry of raw.slice(0, MISSION_OBJECTIVE_KEYS.length)) {
    const record = asRecord(entry);
    const key = MISSION_OBJECTIVE_KEYS.find((known) => known === record?.key);
    if (key && isCount(record?.count)) objectives.push({ key, count: record.count });
  }
  return objectives;
}

function reviveRelic(raw: unknown): MissionRelic | null {
  const record = asRecord(raw);
  if (!record) return null;
  const { item, openedAfterSec } = record;
  const known = typeof item === "string" && item.startsWith("/") && item.length <= MAX_ITEM_CHARS;
  if (!known && item !== null) return null;
  return {
    item: known ? item : null,
    openedAfterSec: isAmount(openedAfterSec) ? openedAfterSec : null,
  };
}

function revivePause(raw: unknown): MissionPause | null {
  const record = asRecord(raw);
  if (!record || !isAmount(record.fromSec) || !isAmount(record.toSec)) return null;
  const { fromSec, toSec } = record;
  return toSec > fromSec ? { fromSec, toSec } : null;
}

function reviveList<T>(raw: unknown, max: number, revive: (entry: unknown) => T | null): T[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, max)
    .map(revive)
    .filter((entry) => entry !== null);
}

/** Stored stats checked field by field; null drops them and keeps the mission. */
export function reviveMissionStats(raw: unknown): MissionRunStats | null {
  const record = asRecord(raw);
  if (!record) return null;
  const { durationSec, kills, curve, waves, steps, objectives, relics, sharedBy } = record;
  const pauses = reviveList(record.pauses, MISSION_STATS_MAX_RELICS, revivePause);
  if (!isAmount(durationSec)) return null;
  if (kills !== null && !isCount(kills)) return null;
  return {
    durationSec,
    kills,
    curve: reviveCurve(curve),
    waves: reviveList(waves, MISSION_STATS_MAX_WAVES, reviveWave),
    steps: reviveList(steps, MAX_STEPS, reviveStep),
    objectives: reviveObjectives(objectives),
    relics: reviveList(relics, MISSION_STATS_MAX_RELICS, reviveRelic),
    ...(pauses.length > 0 ? { pauses } : {}),
    ...(typeof sharedBy === "string" && sharedBy.length <= MAX_PLAYER_CHARS ? { sharedBy } : {}),
  };
}
