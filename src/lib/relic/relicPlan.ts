// The Plan tab: which parts the chosen Prime sets still need, and which relics hold them.

import { componentUniqueNameAliases } from "../../../config/shared/componentNames.js";
import {
  planPartKey,
  shortPrimeName,
  squadChance,
  totalPlanCount,
  type PlanCounts,
} from "../../../config/shared/relicPlan.js";
import { RELIC_QUALITY_MODES } from "../../../config/shared/relicPlannerView.js";
import { partsConsumedBy } from "../inventory/partConsumers.js";
import { itemLabel } from "../itemLabel.js";
import type { ItemDbEntry } from "../../types/inventory.js";
import type { RelicDatabase, RelicGroup, RelicQuality, RelicReward } from "../../types/relics.js";

type ItemDb = Record<string, ItemDbEntry>;
type OwnedRelics = Readonly<Record<string, PlanCounts | undefined>>;

/** A Prime that is an ingredient of another, like the two Bronco Prime of an Akbronco. */
const MAX_NESTING = 2;
/** Above this the exact odds of a set cost too much; see completionChance. */
const MAX_EXACT_STEPS = 3_000_000;
const RARITY_RANK: Record<string, number> = { common: 0, uncommon: 1, rare: 2 };

export interface RelicPlanGoal {
  /** uniqueName of the item the set builds. */
  root: string;
  count: number;
}

interface SetPart {
  key: string;
  /** As the relic names it. */
  reward: RelicReward;
  uniqueName: string;
  label: string;
  perSet: number;
}

interface NestedSet {
  root: string;
  perSet: number;
  recipe: SetRecipe;
}

interface SetRecipe {
  parts: SetPart[];
  nested: NestedSet[];
}

export interface PlanSetOption {
  root: string;
  name: string;
  label: string;
  imageUrl: string | null;
}

interface RewardIndex {
  rewards: Map<string, RelicReward>;
  /** Groups holding a part, by part key. */
  groups: Map<string, RelicGroup[]>;
}

const rewardIndexes = new WeakMap<RelicDatabase, RewardIndex>();

function rewardIndexOf(relicDb: RelicDatabase): RewardIndex {
  const cached = rewardIndexes.get(relicDb);
  if (cached) return cached;
  const index: RewardIndex = { rewards: new Map(), groups: new Map() };
  for (const group of Object.values(relicDb.groups)) {
    for (const reward of group.qualities.intact?.rewards ?? []) {
      if (!reward.uniqueName) continue;
      const key = planPartKey(reward.uniqueName);
      if (!index.rewards.has(key)) index.rewards.set(key, reward);
      const groups = index.groups.get(key);
      if (!groups) index.groups.set(key, [group]);
      else if (!groups.includes(group)) groups.push(group);
    }
  }
  rewardIndexes.set(relicDb, index);
  return index;
}

/** Every relic that holds the part, owned or not. */
function relicsHolding(relicDb: RelicDatabase, uniqueName: string): readonly RelicGroup[] {
  return rewardIndexOf(relicDb).groups.get(planPartKey(uniqueName)) ?? [];
}

/** Copies of every relic that holds the part, all refinements together. */
export function ownedRelicsHolding(
  relicDb: RelicDatabase | null,
  owned: OwnedRelics,
  uniqueName: string | undefined,
): { copies: number; relics: Array<{ group: RelicGroup; count: number }> } | null {
  if (!relicDb || !uniqueName) return null;
  const holding = relicsHolding(relicDb, uniqueName);
  if (holding.length === 0) return null;
  const relics = holding
    .map((group) => ({ group, count: totalPlanCount(owned[group.key]) }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count || a.group.key.localeCompare(b.group.key, "en"));
  return { copies: relics.reduce((sum, { count }) => sum + count, 0), relics };
}

function recipeOf(root: string, itemDb: ItemDb, index: RewardIndex, depth = 0): SetRecipe {
  const entry = itemDb[root];
  const recipe: SetRecipe = { parts: [], nested: [] };
  const rows = [...partsConsumedBy(root, entry)];
  const blueprint = entry?.recipe?.blueprintUniqueName;
  if (
    blueprint &&
    !rows.some((row) => planPartKey(row.uniqueName ?? "") === planPartKey(blueprint))
  ) {
    rows.unshift({ uniqueName: blueprint, itemCount: 1 });
  }
  for (const row of rows) {
    const uniqueName = row.uniqueName ?? "";
    const key = planPartKey(uniqueName);
    const perSet = Math.max(1, row.itemCount ?? 1);
    const reward = index.rewards.get(key);
    if (reward) {
      const component = entry?.components?.find(
        (candidate) => planPartKey(candidate.uniqueName ?? "") === key,
      );
      recipe.parts.push({
        key,
        reward,
        uniqueName: reward.uniqueName ?? uniqueName,
        label: partLabelInSet(itemLabel(component) || itemLabel(reward), itemLabel(entry)),
        perSet,
      });
    } else if (depth < MAX_NESTING && itemDb[uniqueName]?.components?.length) {
      const nested = recipeOf(uniqueName, itemDb, index, depth + 1);
      if (nested.parts.length > 0) recipe.nested.push({ root: uniqueName, perSet, recipe: nested });
    }
  }
  return recipe;
}

/** Some languages repeat the set in each part: "Lavos Prime - Châssis", "Lavos Prime
 *  (Schéma)". On the set's own card that only takes room. */
export function partLabelInSet(label: string, setLabel: string): string {
  if (!setLabel || !label.startsWith(setLabel)) return label;
  const rest = label
    .slice(setLabel.length)
    .replace(/^[\s\-:]+/, "")
    .replace(/^\((.*)\)$/, "$1");
  return rest || label;
}

interface SetCatalog {
  relicDb: RelicDatabase;
  recipes: Map<string, SetRecipe>;
  options: PlanSetOption[];
}

const catalogs = new WeakMap<ItemDb, SetCatalog>();

function catalogOf(itemDb: ItemDb, relicDb: RelicDatabase): SetCatalog {
  const cached = catalogs.get(itemDb);
  if (cached?.relicDb === relicDb) return cached;
  const index = rewardIndexOf(relicDb);
  const catalog: SetCatalog = { relicDb, recipes: new Map(), options: [] };
  for (const [root, entry] of Object.entries(itemDb)) {
    const name = entry.name ?? "";
    if (!/\bPrime\b/.test(name) || entry.isBuildComponent === true) continue;
    if (!entry.components?.length && !entry.recipe) continue;
    const recipe = recipeOf(root, itemDb, index);
    // One part alone is a skin or a lone blueprint, not a set.
    if (recipe.parts.length < 2) continue;
    catalog.recipes.set(root, recipe);
    catalog.options.push({
      root,
      name,
      label: itemLabel(entry) || name,
      imageUrl: entry.imageUrl ?? null,
    });
  }
  catalog.options.sort((a, b) => a.label.localeCompare(b.label));
  catalogs.set(itemDb, catalog);
  return catalog;
}

/** The Prime sets relics can complete. */
export function planSetOptions(itemDb: ItemDb, relicDb: RelicDatabase | null): PlanSetOption[] {
  return relicDb ? catalogOf(itemDb, relicDb).options : [];
}

export interface PlanPartView {
  key: string;
  uniqueName: string;
  reward: RelicReward;
  label: string;
  required: number;
  missing: number;
  /** "none": still to get, and no relic left that holds it. */
  state: "held" | "wanted" | "none";
}

export interface PlanGoalView extends PlanSetOption {
  count: number;
  parts: PlanPartView[];
  /** Chance that the relics held complete it; null while a part has no relic. */
  chance: number | null;
}

interface PlanInput {
  goals: readonly RelicPlanGoal[];
  itemDb: ItemDb;
  relicDb: RelicDatabase | null;
  /** Copies held by uniqueName, without blueprints the foundry already spent. */
  ownership: ReadonlyMap<string, number>;
  /** uniqueNames the foundry is building or holds ready, one entry per build. */
  foundry: readonly string[];
  /** Parts taken since the inventory was read, by part key. */
  picked: ReadonlyMap<string, number>;
  relics: OwnedRelics;
  excluded: ReadonlySet<string>;
  squadSize: number;
  /** False leaves the chances out, for a caller that only needs the parts. */
  odds?: boolean;
}

/** Hands out held copies to the goals in their order, so two sets never share one. */
class Stock {
  private readonly left = new Map<string, number>();
  constructor(private readonly input: PlanInput) {}

  private held(uniqueName: string, key: string): number {
    const { ownership, foundry, picked } = this.input;
    // A blueprint and the part built from it are two copies, each under its own name.
    const spellings = new Set([
      ...componentUniqueNameAliases(uniqueName),
      ...componentUniqueNameAliases(uniqueName.replace(/(?:Blueprint|Component)$/i, "")),
    ]);
    let count = picked.get(key) ?? 0;
    for (const spelling of spellings) count += ownership.get(spelling) ?? 0;
    return count + foundry.filter((product) => planPartKey(product) === key).length;
  }

  /** Copies still missing once `required` were asked for. */
  missing(uniqueName: string, required: number): number {
    const key = planPartKey(uniqueName);
    const left = this.left.get(key) ?? this.held(uniqueName, key);
    const taken = Math.min(left, required);
    this.left.set(key, left - taken);
    return required - taken;
  }
}

function collectParts(
  recipe: SetRecipe,
  sets: number,
  stock: Stock,
  into: Map<string, PlanPartView>,
  itemDb: ItemDb,
  prefix = "",
): void {
  for (const part of recipe.parts) {
    const required = part.perSet * sets;
    const missing = stock.missing(part.uniqueName, required);
    const known = into.get(part.key);
    into.set(part.key, {
      key: part.key,
      uniqueName: part.uniqueName,
      reward: part.reward,
      label: prefix ? `${prefix} ${part.label}` : part.label,
      required: required + (known?.required ?? 0),
      missing: missing + (known?.missing ?? 0),
      state: "held",
    });
  }
  for (const { root, perSet, recipe: nested } of recipe.nested) {
    const required = perSet * sets;
    const missing = stock.missing(root, required);
    collectParts(nested, missing, stock, into, itemDb, shortPrimeName(itemLabel(itemDb[root])));
  }
}

/** Parts and odds of every goal, in the goals' order. */
export function buildPlanGoals(input: PlanInput): PlanGoalView[] {
  const { goals, itemDb, relicDb, relics, excluded, squadSize } = input;
  if (!relicDb) return [];
  const catalog = catalogOf(itemDb, relicDb);
  const stock = new Stock(input);
  const views: PlanGoalView[] = [];
  for (const { root, count } of goals) {
    const recipe = catalog.recipes.get(root);
    const option = catalog.options.find((candidate) => candidate.root === root);
    if (!recipe || !option) continue;
    const parts = new Map<string, PlanPartView>();
    collectParts(recipe, count, stock, parts, itemDb);
    for (const part of parts.values()) {
      if (part.missing <= 0) continue;
      const held = relicsHolding(relicDb, part.uniqueName).some(
        (group) => !excluded.has(group.key) && totalPlanCount(relics[group.key]) > 0,
      );
      part.state = held ? "wanted" : "none";
    }
    const list = [...parts.values()].filter((part) => part.required > 0);
    const chance =
      input.odds === false ? null : completionChance(list, relicDb, relics, excluded, squadSize);
    views.push({ ...option, count, parts: list, chance });
  }
  return views;
}

/** Needs of every goal together, one row per part. */
export function planNeeds(goals: readonly PlanGoalView[]): Map<string, PlanPartView> {
  const needs = new Map<string, PlanPartView>();
  for (const { parts } of goals) {
    for (const part of parts) {
      if (part.missing <= 0) continue;
      const known = needs.get(part.key);
      needs.set(part.key, known ? { ...known, missing: known.missing + part.missing } : part);
    }
  }
  return needs;
}

interface Pool {
  copies: number;
  chances: number[];
}

/** Chance that opening every relic held gives all the missing parts. One relic gives one
 *  reward, so the exact odds follow how many of each part came out so far; with too many
 *  combinations each part is counted on its own instead, which is slightly generous. */
function completionChance(
  parts: readonly PlanPartView[],
  relicDb: RelicDatabase,
  relics: OwnedRelics,
  excluded: ReadonlySet<string>,
  squadSize: number,
): number | null {
  const missing = parts.filter((part) => part.missing > 0);
  if (missing.length === 0) return 1;
  if (missing.some((part) => part.state === "none")) return null;

  const pools: Pool[] = [];
  const groups = new Set(missing.flatMap((part) => relicsHolding(relicDb, part.uniqueName)));
  for (const group of groups) {
    const counts = relics[group.key];
    if (!counts || excluded.has(group.key)) continue;
    for (const quality of RELIC_QUALITY_MODES) {
      if (counts[quality] <= 0) continue;
      const rewards = group.qualities[quality]?.rewards ?? [];
      const chances = missing.map((part) => chanceOf(rewards, part.key));
      const total = chances.reduce((sum, chance) => sum + chance, 0);
      if (total <= 0) continue;
      const scale = squadChance(total, squadSize) / total;
      pools.push({ copies: counts[quality], chances: chances.map((chance) => chance * scale) });
    }
  }

  const states = missing.reduce((product, part) => product * (part.missing + 1), 1);
  const copies = pools.reduce((sum, pool) => sum + pool.copies, 0);
  return states * copies * missing.length <= MAX_EXACT_STEPS
    ? exactChance(missing, pools, states)
    : missing.reduce((product, part, index) => product * partChance(part.missing, pools, index), 1);
}

function chanceOf(rewards: readonly RelicReward[], key: string): number {
  return rewards.reduce(
    (sum, reward) =>
      reward.uniqueName && planPartKey(reward.uniqueName) === key ? sum + reward.chance / 100 : sum,
    0,
  );
}

function exactChance(
  missing: readonly PlanPartView[],
  pools: readonly Pool[],
  states: number,
): number {
  const steps: number[] = [];
  let size = 1;
  for (const part of missing) {
    steps.push(size);
    size *= part.missing + 1;
  }
  let current = new Float64Array(states);
  current[0] = 1;
  for (const { copies, chances } of pools) {
    const any = chances.reduce((sum, chance) => sum + chance, 0);
    for (let copy = 0; copy < copies; copy++) {
      const next = new Float64Array(states);
      for (let state = 0; state < states; state++) {
        const probability = current[state];
        if (probability === 0) continue;
        next[state] += probability * Math.max(0, 1 - any);
        for (let index = 0; index < chances.length; index++) {
          if (chances[index] === 0) continue;
          const got = Math.floor(state / steps[index]) % (missing[index].missing + 1);
          const to = got < missing[index].missing ? state + steps[index] : state;
          next[to] += probability * chances[index];
        }
      }
      current = next;
    }
  }
  return Math.min(1, current[states - 1]);
}

/** Chance of at least `need` copies of one part. */
function partChance(need: number, pools: readonly Pool[], index: number): number {
  let current = new Float64Array(need + 1);
  current[0] = 1;
  for (const { copies, chances } of pools) {
    const chance = chances[index];
    if (chance === 0) continue;
    for (let copy = 0; copy < copies; copy++) {
      const next = new Float64Array(need + 1);
      for (let got = 0; got <= need; got++) {
        next[got] += current[got] * (1 - chance);
        next[Math.min(need, got + 1)] += current[got] * chance;
      }
      current = next;
    }
  }
  return Math.min(1, current[need]);
}

export const PLAN_SORT_MODES = ["chance", "parts", "closest", "stock", "rare", "manual"] as const;
export type PlanSortMode = (typeof PLAN_SORT_MODES)[number];

export interface PlanRelicRow {
  group: RelicGroup;
  counts: PlanCounts;
  left: number;
  quality: RelicQuality;
  rewards: RelicReward[];
  chance: number;
  excluded: boolean;
}

/** Fewest parts missing among the sets this relic has a part for. */
function closestSet(row: PlanRelicRow, goals: readonly PlanGoalView[]): number {
  const keys = new Set(row.rewards.map((reward) => planPartKey(reward.uniqueName ?? "")));
  const counts = goals
    .filter(({ parts }) => parts.some((part) => part.missing > 0 && keys.has(part.key)))
    .map(({ parts }) => parts.reduce((sum, part) => sum + part.missing, 0));
  return counts.length > 0 ? Math.min(...counts) : Number.MAX_SAFE_INTEGER;
}

function rarest(row: PlanRelicRow): number {
  return Math.max(
    ...row.rewards.map((reward) => RARITY_RANK[String(reward.rarity).toLowerCase()] ?? 0),
  );
}

/** The held relics with a missing part, in the order the player picked. */
export function sortPlanRelics(
  rows: readonly PlanRelicRow[],
  goals: readonly PlanGoalView[],
  mode: PlanSortMode,
  descending: boolean,
  manual: readonly string[],
): PlanRelicRow[] {
  const byChance = (a: PlanRelicRow, b: PlanRelicRow): number =>
    b.chance - a.chance || a.group.key.localeCompare(b.group.key, "en", { numeric: true });
  if (mode === "manual") {
    const ranks = new Map(manual.map((key, index) => [key, index]));
    const rankOf = (row: PlanRelicRow): number =>
      ranks.get(row.group.key) ?? Number.MAX_SAFE_INTEGER;
    return [...rows].sort((a, b) => rankOf(a) - rankOf(b) || byChance(a, b));
  }
  const value: Record<Exclude<PlanSortMode, "manual">, (row: PlanRelicRow) => number> = {
    chance: (row) => row.chance,
    parts: (row) => row.rewards.length,
    closest: (row) => -closestSet(row, goals),
    stock: (row) => row.left,
    rare: rarest,
  };
  const sign = descending ? 1 : -1;
  return [...rows].sort((a, b) => sign * (value[mode](b) - value[mode](a)) || byChance(a, b));
}

/** Parts no held relic has, each with the relics that could give it. */
export function partsToFarm(
  needs: ReadonlyMap<string, PlanPartView>,
  relicDb: RelicDatabase | null,
): Array<{ part: PlanPartView; open: RelicGroup[]; vaulted: RelicGroup[] }> {
  if (!relicDb) return [];
  return [...needs.values()]
    .filter((part) => part.state === "none")
    .map((part) => {
      const groups = relicsHolding(relicDb, part.uniqueName);
      return {
        part,
        open: groups.filter((group) => !group.vaulted),
        vaulted: groups.filter((group) => group.vaulted),
      };
    });
}
