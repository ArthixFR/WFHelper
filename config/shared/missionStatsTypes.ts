/** What a mission's log tells about its objective, in the order it happens. */
export const MISSION_STEP_KEYS = [
  "target-found",
  "target-captured",
  "exterminated",
  "boss-reached",
  "boss-killed",
  "sabotaged",
  "hostage-freed",
  "vault",
  "vault-alarm",
  "terminal-reached",
  "terminal-done",
  "cell-reached",
  "cell-cleared",
  "cache",
  "hive",
  "derelict-reached",
  "derelict-cache",
  "ship-opened",
  "ship-boarded",
  "ship-cleared",
  "fighters-cleared",
  "crewships-cleared",
  "base-destroyed",
  // Not an end but a start: the rest of the mission is an extermination.
  "exterminate-started",
] as const;
export type MissionStepKey = (typeof MISSION_STEP_KEYS)[number];

export interface MissionStep {
  key: MissionStepKey;
  /** Seconds into the mission. */
  atSec: number;
  /** Which one, for the vaults, terminals, caches and hives a mission has several of. */
  index?: number;
}

/** What a mission counts, mostly the endless ones. Conduits come on top of a disruption's
 *  rounds; exolizers, ruptures and survivors on top of the rotations of their mode; caches
 *  and safes on top of whatever else a mission counts. */
export const MISSION_OBJECTIVE_KEYS = [
  "waves",
  "rounds",
  "excavators",
  "rotations",
  "conduits",
  "exolizers",
  "vaults",
  "terminals",
  "districts",
  "levels",
  "legacytes",
  "ruptures",
  "hacked",
  "caches",
  "survivors",
  "zones",
  "safes",
  "hives",
] as const;
export type MissionObjectiveKey = (typeof MISSION_OBJECTIVE_KEYS)[number];

export interface MissionObjective {
  key: MissionObjectiveKey;
  /** Finished by the squad. */
  count: number;
}

export interface MissionRelic {
  /** What the player's own relic gave, which need not be what they picked. Null when
   *  the log does not say, as in a solo fissure. */
  item: string | null;
  /** Seconds from the start of its round or mission to the relic opening; null when not
   *  logged. */
  openedAfterSec: number | null;
}

/** A defense wave, or a round, rotation or zone where the objectives count those. */
export interface MissionWaveStats {
  /** Wave number as the game counts it, or the place of the round or
   *  rotation in the mission. */
  index: number;
  /** Seconds into the mission; missing from the ones recorded before it was kept. */
  startSec?: number;
  /** First spawn call to last kill, without the pause before the next wave. */
  durationSec: number;
  /** Null for a wave the game log has no spawn data for. */
  kills: number | null;
}

export interface MissionKillCurve {
  /** Seconds into the mission; above 0 when this PC became host mid-mission. */
  fromSec: number;
  /** Where the readings stop, so the last bucket can be shorter than the others. */
  toSec: number;
  bucketSec: number;
  /** Squad kills per bucket. */
  kills: number[];
}

/** A stretch the game stood still for, as while the squad picks its next relic. */
export interface MissionPause {
  /** Seconds into the mission. */
  fromSec: number;
  toSec: number;
}

/** One mission's pace, read from EE.log. */
export interface MissionRunStats {
  durationSec: number;
  /** Squad kills, worked out from the spawn counters: within a few of the end screen in
   *  most tests, a tenth over it in an Infested disruption. Null when another player
   *  hosted, whose log alone has the spawns. */
  kills: number | null;
  curve: MissionKillCurve | null;
  waves: MissionWaveStats[];
  steps: MissionStep[];
  objectives: MissionObjective[];
  relics: MissionRelic[];
  /** Left out of the kills per minute; missing without any, and from the missions recorded
   *  before they were kept. */
  pauses?: MissionPause[];
  /** The friend who hosted and whose app sent all of this but the relics. */
  sharedBy?: string;
}

/** Most points a stored curve can hold; new ones stay under half of it. */
export const MISSION_CURVE_MAX_BUCKETS = 40;
export const MISSION_STATS_MAX_WAVES = 500;
export const MISSION_STATS_MAX_RELICS = 200;
