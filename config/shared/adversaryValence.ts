import { toFiniteNumber } from "./numeric";
import { asRecord } from "./objectValidation";

/** Kuva, Tenet and Coda weapons: the ones that roll a valence bonus. */
export const ADVERSARY_FACTIONS = ["kuva", "tenet", "coda"] as const;
export type AdversaryFaction = (typeof ADVERSARY_FACTIONS)[number];

/** Inventory collections an adversary weapon can sit in. */
export const ADVERSARY_COLLECTIONS = ["LongGuns", "Pistols", "Melee", "SpaceGuns"] as const;

export interface ValenceBonus {
  element: string;
  /** Percent with one decimal, as the game shows it. */
  bonus: number;
}

const MIN_VALENCE = 25;
export const MAX_VALENCE = 60;
/** A fusion that reaches this is rounded up to the cap by the game. */
const FUSION_SNAPS_TO_MAX = 58;
// The roll is stored as a 30-bit fraction of the 25-60% range. Two weapons were
// checked against the game: 652783104 reads 46.3% and 788835968 reads 50.7%.
const ROLL_MAX = 0x3fffffff;

const ELEMENT_BY_TAG: Readonly<Record<string, string>> = {
  InnateImpactDamage: "Impact",
  InnateHeatDamage: "Heat",
  InnateFreezeDamage: "Cold",
  InnateElectricityDamage: "Electricity",
  InnateToxinDamage: "Toxin",
  InnateMagDamage: "Magnetic",
  InnateRadDamage: "Radiation",
};

/** The elements an adversary weapon can roll, in the game's spelling. */
export const VALENCE_ELEMENTS: readonly string[] = Object.values(ELEMENT_BY_TAG);

const FACTION_BY_PREFIX: ReadonlyArray<[RegExp, AdversaryFaction]> = [
  [/^Kuva /, "kuva"],
  [/^Tenet /, "tenet"],
  [/^(?:Dual )?Coda /, "coda"],
];

/** Read from the English name: the paths share no common folder across the three. */
export function adversaryFaction(name: string | null | undefined): AdversaryFaction | null {
  if (!name) return null;
  return FACTION_BY_PREFIX.find(([prefix]) => prefix.test(name))?.[1] ?? null;
}

/** The valence bonus of one inventory row, or null when it carries none. */
export function parseValence(entry: unknown): ValenceBonus | null {
  const raw = asRecord(entry)?.UpgradeFingerprint;
  if (typeof raw !== "string" || !raw) return null;
  let buffs: unknown;
  try {
    buffs = asRecord(JSON.parse(raw))?.buffs;
  } catch {
    return null;
  }
  if (!Array.isArray(buffs)) return null;
  for (const row of buffs) {
    const buff = asRecord(row);
    const element = typeof buff?.Tag === "string" ? ELEMENT_BY_TAG[buff.Tag] : undefined;
    const roll = toFiniteNumber(buff?.Value);
    if (!element || roll == null) continue;
    const fraction = Math.min(1, Math.max(0, roll / ROLL_MAX));
    const bonus = MIN_VALENCE + (MAX_VALENCE - MIN_VALENCE) * fraction;
    return { element, bonus: Math.round(bonus * 10) / 10 };
  }
  return null;
}

/** What Valence Fusion makes of the better of two bonuses: x1.1, rounded down. */
export function fusedValence(best: number): number {
  const fused = Math.floor(best * 11) / 10;
  return fused >= FUSION_SNAPS_TO_MAX ? MAX_VALENCE : fused;
}

/** Fusions left before the bonus reaches the cap, 0 once it is there. */
export function fusionsToMax(bonus: number): number {
  let count = 0;
  for (let value = bonus; value < MAX_VALENCE && value > 0; value = fusedValence(value)) count++;
  return count;
}

/**
 * Lower-cased English name to the best bonus owned. A copy whose bonus cannot be
 * read maps to null, so callers can tell it from a weapon that is not owned.
 */
export function ownedValenceByName(
  inventory: Record<string, unknown> | null | undefined,
  nameOf: (itemType: string) => string | null | undefined,
): Map<string, number | null> {
  const out = new Map<string, number | null>();
  for (const collection of ADVERSARY_COLLECTIONS) {
    const rows = inventory?.[collection];
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      const itemType = asRecord(row)?.ItemType;
      const name = typeof itemType === "string" ? nameOf(itemType) : null;
      if (!name || !adversaryFaction(name)) continue;
      const key = name.toLowerCase();
      const bonus = parseValence(row)?.bonus ?? null;
      const known = out.get(key) ?? null;
      out.set(key, bonus === null || (known !== null && known >= bonus) ? known : bonus);
    }
  }
  return out;
}
