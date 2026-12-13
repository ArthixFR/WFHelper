// Hits past the game's damage cap, read from EE.log. The game writes a six-line
// block for each hit that lands on an enemy already dead:
//
//   Game [Info]: Damaging dead avatar: RifleSpacemanAvatar3727
//   Game [Info]: Has ragdoll: 0
//   Game [Info]: dd.healthDamage=2147483520, instant kill: 0, base amount: 8.60401e+09 (8.60401e+09)
//   Game [Info]: Source: SentinelAvatar3705
//   Game [Info]: Source obj type: /Lotus/Types/Sentinels/SentinelPowersuits/NautilusPrimeSentinelPowerSuit
//   Game [Info]: DT_EXPLOSION - dmg pct: 1
//
// Hits on living enemies only show as an overflowed damage number (below), which
// says the hit went past the cap but not by how much.
//
// Pure state machine: the IPC layer feeds it lines.

import { DAMAGE_CAP } from "../config/shared/damageCapTypes";

/** dd.healthDamage at the cap reads 2147483520, the float32 just below it. */
const CAPPED_APPLIED_MIN = 2_147_483_000;

const DEAD_AVATAR = /Game \[Info\]: Damaging dead avatar: (\S+)/;
const HEALTH_DAMAGE =
  /Game \[Info\]: dd\.healthDamage=(-?\d+(?:\.\d+)?), instant kill: \d+, base amount: ([-+\d.eE]+)/;
const SOURCE = /Game \[Info\]: Source: (\S+)/;
const SOURCE_TYPE = /Game \[Info\]: Source obj type: (\S+)/;
const DAMAGE_TYPE = /Game \[Info\]: (DT_[A-Z_]+) - dmg pct: ([\d.]+)/;
const LINE_TS = /^[^\d]*(\d+\.\d+)\s/;
// The damage number on screen: a hit past the cap overflows to just above the int32
// minimum. Logged for hits on living enemies too, but without the real amount:
//
//   Sys [Error]: GOT NEGATIVE AMOUNT DAMAGE IN PROCESS TEXT: -2147419520
//   Sys [Error]: From source VoidCloneSentinelAvatar7085 and object TazronWeapon
//   Sys [Info]: To affected entity InfestedUndazoa1999Avatar7058
const OVERFLOW_TEXT = /Sys \[Error\]: GOT NEGATIVE AMOUNT DAMAGE IN PROCESS TEXT: (-\d+)/;
const OVERFLOW_SOURCE = /Sys \[Error\]: From source (\S+) and object (\S+)/;
const OVERFLOW_TARGET = /Sys \[Info\]: To affected entity (\S+)/;
/** Small negatives (-256, -793) are something else; an overflow lands near int32 min. */
const OVERFLOW_MAX = -2_000_000_000;

/** Enemy and other non-player sources: their hits never count. */
const ENEMY_SOURCE_TYPE = /\/(?:Npc\w*|Enemies|Specters?)\//i;

export interface CappedHit {
  /** Game uptime in seconds, from the line stamp; null when the line had none. */
  uptime: number | null;
  /** What the game applied: the cap. */
  applied: number;
  /** What the hit would have done without the cap; null when the log only shows it
   *  went past (an overflowed damage number). */
  base: number | null;
  /** "DT_EXPLOSION" and the like. */
  damageType: string | null;
  /** Instance name such as "SentinelAvatar3705". */
  source: string | null;
  /** The source's item: a unique name, or only its last segment ("TazronWeapon")
   *  for an overflowed damage number. */
  sourceType: string | null;
  /** Instance name of the enemy hit. */
  target: string | null;
}

interface PendingHit {
  uptime: number | null;
  target: string | null;
  applied: number | null;
  base: number | null;
  source: string | null;
  sourceType: string | null;
}

export function isCappedHit(applied: number, base: number): boolean {
  return applied >= CAPPED_APPLIED_MIN || base >= DAMAGE_CAP;
}

function isEnemySourceType(sourceType: string | null): boolean {
  return !!sourceType && ENEMY_SOURCE_TYPE.test(sourceType);
}

function uptimeOf(line: string): number | null {
  const match = LINE_TS.exec(line);
  return match ? Number(match[1]) : null;
}

function empty(uptime: number | null, target: string | null): PendingHit {
  return { uptime, target, applied: null, base: null, source: null, sourceType: null };
}

interface PendingOverflow {
  uptime: number | null;
  source: string | null;
  sourceType: string | null;
}

export function createDamageCapParser() {
  let pending: PendingHit | null = null;
  let overflow: PendingOverflow | null = null;

  /** The three overflow lines come together; other lines in between are skipped. */
  function feedOverflowLine(line: string): CappedHit | null {
    const text = OVERFLOW_TEXT.exec(line);
    if (text) {
      overflow =
        Number(text[1]) <= OVERFLOW_MAX
          ? { uptime: uptimeOf(line), source: null, sourceType: null }
          : null;
      return null;
    }
    if (!overflow) return null;
    const source = OVERFLOW_SOURCE.exec(line);
    if (source) {
      overflow.source = source[1];
      overflow.sourceType = source[2];
      return null;
    }
    const target = OVERFLOW_TARGET.exec(line);
    if (!target) return null;
    const done = overflow;
    overflow = null;
    if (!done.source) return null;
    return {
      uptime: done.uptime,
      applied: DAMAGE_CAP,
      base: null,
      damageType: null,
      source: done.source,
      sourceType: done.sourceType,
      target: target[1],
    };
  }

  /** Returns the hit a line completes, when it is capped and the player's. */
  function feedLine(line: string): CappedHit | null {
    if (line.includes("Sys [")) return feedOverflowLine(line);
    // Cheap reject first: nearly every log line is something else.
    if (!line.includes("Game [Info]: ")) return null;

    const dead = DEAD_AVATAR.exec(line);
    if (dead) {
      pending = empty(uptimeOf(line), dead[1]);
      return null;
    }

    const damage = HEALTH_DAMAGE.exec(line);
    if (damage) {
      // A block may arrive without its first line; start from the numbers.
      if (!pending || pending.applied !== null) pending = empty(uptimeOf(line), null);
      pending.uptime ??= uptimeOf(line);
      pending.applied = Number(damage[1]);
      pending.base = Number(damage[2]);
      return null;
    }

    if (!pending || pending.applied === null) return null;

    const sourceType = SOURCE_TYPE.exec(line);
    if (sourceType) {
      pending.sourceType = sourceType[1];
      return null;
    }
    const source = SOURCE.exec(line);
    if (source) {
      pending.source = source[1];
      return null;
    }

    const type = DAMAGE_TYPE.exec(line);
    if (!type) return null;

    const done = pending;
    pending = null;
    const applied = done.applied ?? 0;
    const base = Number.isFinite(done.base) ? (done.base ?? 0) : 0;
    if (!isCappedHit(applied, base)) return null;
    if (isEnemySourceType(done.sourceType)) return null;
    return {
      uptime: done.uptime,
      applied,
      base: Math.max(base, applied),
      damageType: type[1],
      source: done.source,
      sourceType: done.sourceType,
      target: done.target,
    };
  }

  return {
    feedLine,
    reset(): void {
      pending = null;
      overflow = null;
    },
  };
}

/** "/Lotus/.../SentinelFreezeRayPrimeRifle" -> "Freeze Ray Prime Rifle", for sources
 *  the item database does not know. */
export function humanizeSourceType(sourceType: string): string {
  const leaf = sourceType.split("/").filter(Boolean).pop() ?? sourceType;
  const trimmed = leaf
    .replace(/^(?:Sentinel|Crp|Grn|Tn|Inf|Orokin)(?=[A-Z])/, "")
    .replace(/(?:Sentinel)?Power[Ss]uit$/, "")
    .replace(/Suit$/, "")
    .replace(/Weapon$/, "");
  const spaced = (trimmed || leaf)
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .trim();
  return spaced || leaf;
}

/** "DT_EXPLOSION" -> "explosion": the i18n key suffix for the damage type. */
export function damageTypeKey(damageType: string | null): string | null {
  if (!damageType) return null;
  const key = damageType.replace(/^DT_/, "").toLowerCase();
  return /^[a-z_]+$/.test(key) ? key : null;
}
