// Which traits each weapon's riven can roll, from DE's export alone: the export
// marks the restricted traits and the rules below turn those marks into a pool.
// Spliced traits never roll; a Riven Splicer makes them from two ingredients.

import { readPepExport } from "./bundledGameData";
import { rivenLabelTemplate } from "./rivenLabels";
import * as rivenData from "./rivenData";
import { getRivenTypeLabel } from "./rivenFingerprint";
import type {
  PlannerSplice,
  PlannerTrait,
  PlannerWeapon,
  PoolState,
} from "../config/shared/rivenOdds";

const PHYSICAL_INDEX: Readonly<Record<string, number>> = {
  WeaponImpactDamageMod: 0,
  WeaponArmorPiercingDamageMod: 1,
  WeaponSlashDamageMod: 2,
};
/** DamageTypes (Impact, Puncture, Slash) needs about a quarter of the physical
 *  damage. DE keeps a few exceptions to itself, so shares near the line stay
 *  unresolved and the odds span both ways. */
const PHYSICAL_EXCLUDED_BELOW = 0.2;
const PHYSICAL_ALLOWED_ABOVE = 0.3;
/** Rolls on projectile weapons only. */
const PROJECTILE_SPEED_TAG = "WeaponProjectileSpeedMod";
/** NotSentinel traits never roll on companion weapons; older rivens keep them
 *  only while locked, so they are vintage there. */
const SENTINEL_WEAPON_TAG = "SENTINEL_WEAPON";
const GRIMOIRE_PATH = /\/Grimoire\//i;
/** Removed from Grimoire rivens in Hotfix 38.0.10; the other Grimoire limits never rolled. */
const GRIMOIRE_VINTAGE = new Set(["WeaponClipMaxMod"]);
const MODULAR_TYPES = new Set(["Kitgun", "Zaw"]);

interface ExportEntry {
  tag: string;
  canBeBuff?: boolean;
  canBeCurse?: boolean;
  isAdvancedTrait?: boolean;
  buffRestrictions?: string[];
  curseRestrictions?: string[];
  upgradeValues?: Array<{ locTag?: string }>;
}

interface ExportRiven {
  upgradeEntries?: ExportEntry[];
  mergeOptions?: Array<{
    resultTag?: string;
    primaryIngredient?: string;
    secondaryIngredient?: string;
  }>;
}

function exportRiven(rivenTypeKey: string): ExportRiven | null {
  const upgrades = readPepExport("ExportUpgrades") as Record<string, ExportRiven> | undefined;
  const riven = upgrades?.[rivenTypeKey];
  return riven && Array.isArray(riven.upgradeEntries) ? riven : null;
}

function damagePerShot(uniqueName: string): number[] {
  const weapons = readPepExport("ExportWeapons") as
    | Record<string, { damagePerShot?: unknown }>
    | undefined;
  const raw = weapons?.[uniqueName]?.damagePerShot;
  return Array.isArray(raw) ? raw.map((v) => (typeof v === "number" ? v : 0)) : [];
}

/** A card label without its value, unit, colour tags or bracketed qualifier. */
function cleanLabel(raw: string | undefined): string {
  return String(raw || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\|[^|]*\|/g, " ")
    .replace(/\([^()]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:[%\uFF05+]|s|x|\u00D7)(?=\s|$)/u, "")
    .replace(/[%\uFF05]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function labelFor(entry: ExportEntry, melee: boolean): string {
  const english = rivenData.getStatDisplayName(entry.tag, melee);
  const locTag = entry.upgradeValues?.[0]?.locTag;
  return (locTag && cleanLabel(rivenLabelTemplate(locTag))) || english;
}

function physicalState(tag: string, damage: readonly number[], modular: boolean): PoolState {
  if (modular) return "unresolved";
  const physical = (damage[0] ?? 0) + (damage[1] ?? 0) + (damage[2] ?? 0);
  if (physical <= 0) return "excluded";
  const share = (damage[PHYSICAL_INDEX[tag]] ?? 0) / physical;
  if (share < PHYSICAL_EXCLUDED_BELOW) return "excluded";
  if (share > PHYSICAL_ALLOWED_ABOVE) return "allowed";
  return "unresolved";
}

interface Restriction {
  state: PoolState;
  vintage: boolean;
}

function restrictionFor(
  entry: ExportEntry,
  restrictions: readonly string[],
  ctx: { damage: readonly number[]; modular: boolean; sentinel: boolean; grimoire: boolean },
): Restriction | null {
  if (restrictions.includes("NotSentinel") && ctx.sentinel) {
    return { state: "excluded", vintage: true };
  }
  if (restrictions.includes("NotGrimoire") && ctx.grimoire) {
    return { state: "excluded", vintage: GRIMOIRE_VINTAGE.has(entry.tag) };
  }
  if (restrictions.includes("DamageTypes") && entry.tag in PHYSICAL_INDEX) {
    return { state: physicalState(entry.tag, ctx.damage, ctx.modular), vintage: false };
  }
  return null;
}

/** One weapon's riven pool and splices, or null when the weapon takes no riven. */
export function buildPlannerWeapon(weaponName: string): PlannerWeapon | null {
  const facts = rivenData.getRivenWeaponFacts(weaponName);
  if (!facts) return null;
  const riven = exportRiven(facts.rivenTypeKey);
  if (!riven) return null;
  const rivenType = getRivenTypeLabel(facts.rivenTypeKey);
  const melee = rivenType === "Melee" || rivenType === "Zaw";
  const ctx = {
    damage: damagePerShot(facts.uniqueName),
    modular: MODULAR_TYPES.has(rivenType),
    sentinel: facts.compatibilityTags.includes(SENTINEL_WEAPON_TAG),
    grimoire: GRIMOIRE_PATH.test(facts.uniqueName),
  };
  const projectile = facts.compatibilityTags.includes("PROJECTILE");

  const traits: PlannerTrait[] = [];
  const advanced = new Map<string, ExportEntry>();
  for (const entry of riven.upgradeEntries ?? []) {
    if (typeof entry?.tag !== "string") continue;
    if (entry.isAdvancedTrait) {
      advanced.set(entry.tag, entry);
      continue;
    }
    const side = (
      allowed: boolean | undefined,
      restrictions: string[] | undefined,
    ): Restriction => {
      if (allowed === false) return { state: "excluded", vintage: false };
      if (entry.tag === PROJECTILE_SPEED_TAG && !projectile) {
        return { state: "excluded", vintage: false };
      }
      return restrictionFor(entry, restrictions ?? [], ctx) ?? { state: "allowed", vintage: false };
    };
    const positive = side(entry.canBeBuff, entry.buffRestrictions);
    const negative = side(entry.canBeCurse, entry.curseRestrictions);
    traits.push({
      tag: entry.tag,
      name: labelFor(entry, melee),
      positive: positive.state,
      negative: negative.state,
      vintage: positive.vintage || negative.vintage,
    });
  }

  const splices = new Map<string, PlannerSplice>();
  for (const option of riven.mergeOptions ?? []) {
    const { resultTag, primaryIngredient: a, secondaryIngredient: b } = option ?? {};
    if (!resultTag || !a || !b) continue;
    const entry = advanced.get(resultTag);
    let splice = splices.get(resultTag);
    if (!splice) {
      splice = {
        tag: resultTag,
        name: entry ? labelFor(entry, melee) : rivenData.getStatDisplayName(resultTag, melee),
        recipes: [],
      };
      splices.set(resultTag, splice);
    }
    (splice.recipes as Array<readonly [string, string]>).push([a, b]);
  }

  return { name: weaponName, rivenType, traits, splices: [...splices.values()] };
}

/** Weapons that take a riven, by English name. */
export function plannerWeaponNames(): string[] {
  return rivenData.getAllRivenWeaponNames().filter((name) => rivenData.resolveRivenType(name));
}
