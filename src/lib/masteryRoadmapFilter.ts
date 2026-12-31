import { adversaryFaction } from "../../config/shared/adversaryValence.js";
import type { MessageKey } from "./i18n.js";
import { itemLabel } from "./itemLabel.js";
import {
  ROADMAP_SOURCES,
  type MasteryRoadmap,
  type MasteryRoadmapRecommendation,
  type RoadmapSource,
} from "./masteryRoadmap.js";

export const ROADMAP_FAMILIES = ["prime", "lich", "other"] as const;
export type RoadmapFamily = (typeof ROADMAP_FAMILIES)[number];

export type RoadmapSort = "recommended" | "xp" | "price";

export const ROADMAP_SOURCE_LABELS: Record<RoadmapSource, MessageKey> = {
  easy: "mastery.roadmap.easy",
  relics: "common.relics",
  platinum: "common.platinum",
  hunt: "mastery.roadmap.hunt",
};

/** Percent steps offered for "Relics first". */
export const RELIC_CHANCE_STEPS = [10, 25, 50, 75, 90] as const;

const MAX_CATEGORIES = 20;

/** What the roadmap shows. An empty group shows everything in it. */
export interface RoadmapFilter {
  sources: RoadmapSource[];
  families: RoadmapFamily[];
  categories: string[];
}

interface RoadmapViewOptions {
  filter: RoadmapFilter;
  search: string;
  /** Gives an item both your relics and players can supply a single source. */
  relicsFirst: boolean;
  /** Relic chance, 0 to 1, from which such an item belongs to the relics. */
  minRelicChance: number;
}

export interface RoadmapEntry {
  /** The way the card recommends, and the one its XP counts for. */
  source: RoadmapSource;
  item: MasteryRoadmapRecommendation;
  /** The other way to get the same item, when there is one. */
  other: MasteryRoadmapRecommendation | null;
}

interface RoadmapGain {
  source: RoadmapSource;
  count: number;
  xp: number;
}

export interface RoadmapView {
  /** In recommended order. */
  entries: RoadmapEntry[];
  /** Items each option would show, given the search and the other groups. */
  counts: {
    sources: Record<RoadmapSource, number>;
    families: Record<RoadmapFamily, number>;
    categories: Record<string, number>;
  };
  /** Mastery of the shown items by source, without the empty ones. */
  gains: RoadmapGain[];
  /** Items both your relics and players can supply, by where the rule puts them. */
  twoWay: { total: number; relics: number };
}

interface Candidate {
  options: Partial<Record<RoadmapSource, MasteryRoadmapRecommendation>>;
  sources: RoadmapSource[];
  family: RoadmapFamily;
  category: string;
}

export function emptyRoadmapFilter(): RoadmapFilter {
  return { sources: [], families: [], categories: [] };
}

function pickKnown<T extends string>(value: unknown, allowed: readonly T[]): T[] {
  return Array.isArray(value) ? allowed.filter((entry) => value.includes(entry)) : [];
}

/** Reads a stored filter, dropping anything the roadmap no longer offers. */
export function normalizeRoadmapFilter(raw: unknown): RoadmapFilter {
  if (!raw || typeof raw !== "object") return emptyRoadmapFilter();
  const value = raw as Record<string, unknown>;
  const categories = Array.isArray(value.categories) ? value.categories : [];
  return {
    sources: pickKnown(value.sources, ROADMAP_SOURCES),
    families: pickKnown(value.families, ROADMAP_FAMILIES),
    categories: [
      ...new Set(categories.filter((entry): entry is string => typeof entry === "string")),
    ].slice(0, MAX_CATEGORIES),
  };
}

export function isRoadmapFilterEmpty(filter: RoadmapFilter): boolean {
  return (
    filter.sources.length === 0 && filter.families.length === 0 && filter.categories.length === 0
  );
}

export function toggled<T>(list: readonly T[], value: T): T[] {
  return list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value];
}

function familyOf(item: MasteryRoadmapRecommendation): RoadmapFamily {
  if (adversaryFaction(item.name)) return "lich";
  return item.isPrime ? "prime" : "other";
}

function collectCandidates(roadmap: MasteryRoadmap): Candidate[] {
  const byItem = new Map<string, Candidate>();
  for (const source of ROADMAP_SOURCES) {
    for (const item of roadmap[source]) {
      const key = item.uniqueName || item.internalName;
      const known = byItem.get(key);
      if (known) {
        known.options[source] = item;
        known.sources.push(source);
        continue;
      }
      byItem.set(key, {
        options: { [source]: item },
        sources: [source],
        family: familyOf(item),
        category: item.category,
      });
    }
  }
  return [...byItem.values()];
}

function isTwoWay(candidate: Candidate): boolean {
  return candidate.options.relics !== undefined && candidate.options.platinum !== undefined;
}

function withSingleSource(candidate: Candidate, minRelicChance: number): Candidate {
  if (!isTwoWay(candidate)) return candidate;
  const chance = candidate.options.relics?.relicProbability ?? 0;
  return { ...candidate, sources: [chance >= minRelicChance ? "relics" : "platinum"] };
}

function accepts<T>(selected: readonly T[], value: T): boolean {
  return selected.length === 0 || selected.includes(value);
}

export function buildRoadmapView(
  roadmap: MasteryRoadmap,
  { filter, search, relicsFirst, minRelicChance }: RoadmapViewOptions,
): RoadmapView {
  const collected = collectCandidates(roadmap);
  const all = relicsFirst
    ? collected.map((candidate) => withSingleSource(candidate, minRelicChance))
    : collected;
  const twoWay = all.filter(isTwoWay);

  const counts: RoadmapView["counts"] = {
    sources: { easy: 0, relics: 0, platinum: 0, hunt: 0 },
    families: { prime: 0, lich: 0, other: 0 },
    categories: {},
  };
  // A selected category stays listed after its last item is mastered, so it can be cleared.
  for (const category of filter.categories) counts.categories[category] = 0;
  for (const { category } of all) counts.categories[category] = 0;

  const needle = search.trim().toLowerCase();
  const shown = new Map<MasteryRoadmapRecommendation, RoadmapEntry>();
  for (const candidate of all) {
    const { options, sources, family, category } = candidate;
    const first = options[sources[0]];
    if (!first) continue;
    // Match both: the list shows the localized name but traders search in English.
    if (
      needle &&
      !first.name.toLowerCase().includes(needle) &&
      !itemLabel(first).toLowerCase().includes(needle)
    ) {
      continue;
    }

    const source = sources.find((entry) => accepts(filter.sources, entry));
    const familyOk = accepts(filter.families, family);
    const categoryOk = accepts(filter.categories, category);
    if (familyOk && categoryOk) for (const entry of sources) counts.sources[entry] += 1;
    if (source && categoryOk) counts.families[family] += 1;
    if (source && familyOk) counts.categories[category] += 1;
    if (!source || !familyOk || !categoryOk) continue;

    const item = options[source];
    if (!item) continue;
    const other = isTwoWay(candidate) ? options[source === "relics" ? "platinum" : "relics"] : null;
    shown.set(item, { source, item, other: other ?? null });
  }

  // Each source already lists its items best first.
  const entries: RoadmapEntry[] = [];
  const gains: RoadmapGain[] = [];
  for (const source of ROADMAP_SOURCES) {
    let xp = 0;
    let count = 0;
    for (const item of roadmap[source]) {
      const entry = shown.get(item);
      if (!entry) continue;
      entries.push(entry);
      count += 1;
      xp += item.masteryXpRemaining;
    }
    if (count > 0) gains.push({ source, count, xp });
  }

  return {
    entries,
    counts,
    gains,
    twoWay: {
      total: twoWay.length,
      relics: twoWay.filter(({ sources }) => sources.includes("relics")).length,
    },
  };
}

function purchaseCost({ source, item }: RoadmapEntry): number {
  return source === "platinum" && item.estimatedCost != null
    ? item.estimatedCost
    : Number.MAX_SAFE_INTEGER;
}

/** Ties keep the recommended order. */
export function sortRoadmapEntries(
  entries: readonly RoadmapEntry[],
  sort: RoadmapSort,
): RoadmapEntry[] {
  const sorted = [...entries];
  if (sort === "xp") {
    sorted.sort((a, b) => b.item.masteryXpRemaining - a.item.masteryXpRemaining);
  } else if (sort === "price") {
    sorted.sort((a, b) => purchaseCost(a) - purchaseCost(b));
  }
  return sorted;
}
