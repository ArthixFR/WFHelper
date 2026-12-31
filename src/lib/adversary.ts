import {
  ADVERSARY_COLLECTIONS,
  adversaryFaction,
  fusionsToMax,
  MAX_VALENCE,
  parseValence,
  type AdversaryFaction,
  type ValenceBonus,
} from "../../config/shared/adversaryValence.js";
import {
  offerUse,
  type AdversaryOffer,
  type OfferUse,
} from "../../config/shared/adversaryVendors.js";
import { toFiniteOr } from "../../config/shared/numeric.js";
import type { SortDirection } from "../types/filters.js";
import type { ItemDbEntry, ParsedItem, RawInventoryData } from "../types/inventory.js";
import type { MessageKey } from "./i18n.js";
import { compareItemLabels, itemLabel } from "./itemLabel.js";

/** Vendor names read the same in every game language. */
export const ADVERSARY_VENDOR_NAMES: Record<AdversaryOffer["vendor"], string> = {
  tenet: "Ergo Glast",
  coda: "Eleanor",
};

export const ADVERSARY_MAX_RANK = 40;
/** Forma that unlock rank 40: two ranks each past 30. */
export const ADVERSARY_MAX_FORMA = 5;

export const ADVERSARY_SLOTS = ["primary", "secondary", "melee", "archgun"] as const;
export type AdversarySlot = (typeof ADVERSARY_SLOTS)[number];

export const ADVERSARY_STATES = ["all", "owned", "missing", "improvable", "offered"] as const;
export type AdversaryState = (typeof ADVERSARY_STATES)[number];

export const ADVERSARY_SORTS = ["valence", "rank", "owned", "name", "type"] as const;
export type AdversarySort = (typeof ADVERSARY_SORTS)[number];

const SLOT_BY_COLLECTION: Record<(typeof ADVERSARY_COLLECTIONS)[number], AdversarySlot> = {
  LongGuns: "primary",
  Pistols: "secondary",
  Melee: "melee",
  SpaceGuns: "archgun",
};

const ELEMENT_KEYS: Readonly<Record<string, MessageKey>> = {
  Impact: "pt.element.impact",
  Puncture: "pt.element.puncture",
  Slash: "pt.element.slash",
  Heat: "pt.element.heat",
  Cold: "pt.element.cold",
  Electricity: "pt.element.electric",
  Toxin: "pt.element.toxin",
  Blast: "pt.element.blast",
  Corrosive: "pt.element.corrosive",
  Gas: "pt.element.gas",
  Magnetic: "pt.element.magnetic",
  Radiation: "pt.element.radiation",
  Viral: "pt.element.viral",
};

export function elementKey(element: string): MessageKey | null {
  return ELEMENT_KEYS[element] ?? null;
}

export interface AdversaryWeapon {
  faction: AdversaryFaction;
  slot: AdversarySlot;
  /** English name, the join key for the vendor tables. */
  name: string;
  displayName?: string;
  uniqueName: string;
  imageUrl: string;
  /** Copies in the arsenal. */
  copies: number;
  /** The best bonus owned, absent when no copy is owned or none could be read. */
  valence?: ValenceBonus;
  /** Bonuses of the other copies, best first: what a fusion would consume. */
  spareValences: ValenceBonus[];
  /** Valence fusions left before the best bonus reaches 60%. */
  fusionsLeft: number;
  /** Highest rank among the owned copies, or the rank last reached when none is. */
  rank: number;
  mastered: boolean;
  /** Most forma on one copy, capped at the five that count for the rank. */
  forma: number;
  /** What the vendor of this weapon sells right now, and why it is worth buying. */
  offer?: AdversaryOffer;
  offerUse?: OfferUse;
}

interface OwnedCopies {
  count: number;
  valences: ValenceBonus[];
  forma: number;
}

function ownedCopies(inventory: RawInventoryData | null): Map<string, OwnedCopies> {
  const out = new Map<string, OwnedCopies>();
  for (const collection of ADVERSARY_COLLECTIONS) {
    const rows = inventory?.[collection];
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (!row?.ItemType) continue;
      const copies = out.get(row.ItemType) ?? { count: 0, valences: [], forma: 0 };
      copies.count += 1;
      copies.forma = Math.max(copies.forma, Math.floor(toFiniteOr(row.Polarized)));
      const valence = parseValence(row);
      if (valence) copies.valences.push(valence);
      out.set(row.ItemType, copies);
    }
  }
  for (const copies of out.values()) copies.valences.sort((a, b) => b.bonus - a.bonus);
  return out;
}

function slotOf(entry: ItemDbEntry): AdversarySlot | null {
  // Blueprints share the weapon's name and product category.
  if (entry.isBuildComponent || entry.masterable === false) return null;
  const collection = ADVERSARY_COLLECTIONS.find((key) => key === entry.productCategory);
  return collection ? SLOT_BY_COLLECTION[collection] : null;
}

type MasteryRow = Pick<ParsedItem, "uniqueName" | "rank" | "status">;

/** Every Kuva, Tenet and Coda weapon the item DB knows, owned or not. */
export function buildAdversaryWeapons(
  itemDb: Record<string, ItemDbEntry>,
  inventory: RawInventoryData | null,
  mastery: readonly MasteryRow[] = [],
  offers: readonly AdversaryOffer[] = [],
): AdversaryWeapon[] {
  const owned = ownedCopies(inventory);
  const masteryByName = new Map(mastery.map((row) => [row.uniqueName, row]));
  const offerByName = new Map(offers.map((offer) => [offer.name.toLowerCase(), offer]));
  const weapons = new Map<string, AdversaryWeapon>();

  for (const [uniqueName, entry] of Object.entries(itemDb ?? {})) {
    const faction = adversaryFaction(entry.name);
    const slot = faction && slotOf(entry);
    if (!faction || !slot || !entry.name) continue;
    const copies = owned.get(uniqueName);
    const known = weapons.get(entry.name);
    if (known && (known.copies > 0 || !copies)) continue;

    const [valence, ...spareValences] = copies?.valences ?? [];
    const progress = masteryByName.get(uniqueName);
    const offer = offerByName.get(entry.name.toLowerCase());
    // An owned weapon whose bonus could not be read has nothing to compare with.
    const use =
      offer && (valence || !copies) ? offerUse(valence?.bonus ?? null, offer.bonus) : null;
    weapons.set(entry.name, {
      faction,
      slot,
      name: entry.name,
      ...(entry.displayName ? { displayName: entry.displayName } : {}),
      uniqueName,
      imageUrl: entry.imageUrl || "",
      copies: copies?.count ?? 0,
      ...(valence ? { valence } : {}),
      spareValences,
      fusionsLeft: valence ? fusionsToMax(valence.bonus) : 0,
      rank: Math.min(ADVERSARY_MAX_RANK, progress?.rank ?? 0),
      mastered: progress?.status === "mastered",
      forma: Math.min(ADVERSARY_MAX_FORMA, copies?.forma ?? 0),
      ...(offer ? { offer } : {}),
      ...(use ? { offerUse: use } : {}),
    });
  }
  return [...weapons.values()];
}

export interface AdversaryFilters {
  faction: AdversaryFaction | "all";
  slot: AdversarySlot | "all";
  element: string;
  state: AdversaryState;
  search: string;
}

function matchesState(weapon: AdversaryWeapon, state: AdversaryState): boolean {
  switch (state) {
    case "owned":
      return weapon.copies > 0;
    case "missing":
      return weapon.copies === 0;
    case "improvable":
      return weapon.fusionsLeft > 0;
    case "offered":
      return weapon.offerUse !== undefined;
    default:
      return true;
  }
}

export function filterAdversary(
  weapons: readonly AdversaryWeapon[],
  filters: AdversaryFilters,
): AdversaryWeapon[] {
  const needle = filters.search.trim().toLowerCase();
  return weapons.filter(
    (weapon) =>
      (filters.faction === "all" || weapon.faction === filters.faction) &&
      (filters.slot === "all" || weapon.slot === filters.slot) &&
      (filters.element === "all" || weapon.valence?.element === filters.element) &&
      matchesState(weapon, filters.state) &&
      (!needle ||
        weapon.name.toLowerCase().includes(needle) ||
        itemLabel(weapon).toLowerCase().includes(needle)),
  );
}

/** Higher is further along; a weapon that is not owned sits below any that is. */
function sortValue(weapon: AdversaryWeapon, sort: AdversarySort): number {
  const owned = weapon.copies > 0;
  switch (sort) {
    case "valence":
      return owned ? (weapon.valence?.bonus ?? 0) : -1;
    case "rank":
      return owned ? weapon.rank * 10 + weapon.forma : -1 + weapon.rank / 100;
    case "owned":
      return owned ? 1 : 0;
    case "type":
      return ADVERSARY_SLOTS.indexOf(weapon.slot);
    default:
      return 0;
  }
}

/** Names and types read A to Z first, progress reads highest first. */
export function defaultAdversaryDirection(sort: AdversarySort): SortDirection {
  return sort === "name" || sort === "type" ? "asc" : "desc";
}

/** Ties always fall back to the name A to Z, whichever way the sort runs. */
export function sortAdversary(
  weapons: readonly AdversaryWeapon[],
  sort: AdversarySort,
  direction: SortDirection,
): AdversaryWeapon[] {
  const sign = direction === "asc" ? 1 : -1;
  return [...weapons].sort((a, b) => {
    if (sort === "name") return sign * compareItemLabels(a, b);
    return sign * (sortValue(a, sort) - sortValue(b, sort)) || compareItemLabels(a, b);
  });
}

export function summarizeAdversary(weapons: readonly AdversaryWeapon[]): {
  total: number;
  owned: number;
  maxed: number;
} {
  return {
    total: weapons.length,
    owned: weapons.filter((weapon) => weapon.copies > 0).length,
    maxed: weapons.filter((weapon) => (weapon.valence?.bonus ?? 0) >= MAX_VALENCE).length,
  };
}
