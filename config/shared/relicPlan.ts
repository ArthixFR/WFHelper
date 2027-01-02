// Which relics to open for the Prime sets a player wants. The Plan tab and the in-game
// overlay both rank with this file, so they can never name two different relics.

import { asRecord } from "./objectValidation";
import { RELIC_QUALITY_MODES, type RelicQuality } from "./relicPlannerView";

/** Requiem relics hold no Prime part, and an Omnia fissure refuses them. */
export const PLAN_TIERS = ["Lith", "Meso", "Neo", "Axi"] as const;
export const OMNIA_FISSURE = "Omnia";

const MIN_SQUAD_SIZE = 1;
const MAX_SQUAD_SIZE = 4;
const MAX_PARTS = 800;
const MAX_RELIC_KEYS = 4_000;
const MAX_KEY_LENGTH = 64;
const MAX_UNIQUE_NAME_LENGTH = 200;
const MAX_NEED = 99;
/** A friend's part counts for less than one of this player's own. */
const FRIEND_WEIGHT = 0.7;

export type PlanCounts = Record<RelicQuality, number>;

interface PlanReward {
  uniqueName?: string | null;
  chance: number;
}

export interface PlanRelicGroup<R extends PlanReward = PlanReward> {
  key: string;
  tier: string;
  qualities: { [quality in RelicQuality]?: { uniqueName: string | null; rewards: R[] } };
}

interface RelicPlanPart {
  uniqueName: string;
  /** Copies still to get, without what the session's openings gave. */
  need: number;
}

/** What the Plan tab tells main; main adds the inventory and the openings itself. */
export interface RelicPlanPush {
  showInGame: boolean;
  share: boolean;
  countFriends: boolean;
  squadSize: number;
  parts: RelicPlanPart[];
  /** Relics the player keeps, by group key. */
  excluded: string[];
  /** The tab's own order of relics; null ranks by chance. */
  order: string[] | null;
}

interface RelicPlanOption {
  uniqueName: string | null;
  name: string;
  displayName?: string;
}

/** Who said which reward was taken. */
type RelicPickSource =
  /** The selected card was read off the screen. */
  | "screen"
  /** Only the cards were read: a wanted part among them passes for taken. */
  | "guess"
  | "player"
  /** The inventory after the mission. */
  | "inventory";

/** One relic opened since the inventory was last read. */
export interface RelicPlanOpening {
  id: number;
  at: number;
  /** Null when the relic was not the one the plan named. */
  relic: string | null;
  quality: RelicQuality | null;
  options: RelicPlanOption[];
  /** uniqueName of the reward taken; null when none of them is wanted or known. */
  picked: string | null;
  source: RelicPickSource;
}

export interface RelicPlanFriend {
  name: string;
  parts: Array<RelicPlanOption & { need: number }>;
  /** Relics they have for those parts, best first. */
  relics: Array<{ key: string; count: number }>;
}

/** What main knows that the tab cannot: openings, friends and the running fissure. */
export interface RelicPlanState {
  openings: RelicPlanOpening[];
  friends: RelicPlanFriend[];
  /** "Lith" to "Axi" or "Omnia"; null outside a fissure. */
  fissure: string | null;
}

export const EMPTY_RELIC_PLAN_STATE: RelicPlanState = { openings: [], friends: [], fissure: null };

/** The plan as the relic screen's overlay shows it, texts ready. */
export interface RelicPlanOverlay {
  fissure: string | null;
  /** Relics opened since the inventory was read. */
  opened: number;
  last: { relic: string | null; took: string | null } | null;
  rows: Array<{
    relic: string;
    quality: RelicQuality;
    left: number;
    chance: number;
    /** Without friends, the part is for this player. */
    parts: Array<{ label: string; friends: string[] }>;
  }>;
  /** Relics past the rows. */
  more: number;
  /** The relic each friend would open next; `owned` counts this player's copies of it. */
  friends: Array<{ name: string; relic: string | null; owned: number }>;
}

/** One key for the spellings of a part: a set lists ...Component, the relic and the
 *  inventory ...Blueprint. */
export function planPartKey(uniqueName: string): string {
  return uniqueName.replace(/(?:Blueprint|Component)$/i, "").toLowerCase();
}

/** "Lavos Prime Chassis Blueprint" as "Lavos Chassis": every part here is a Prime one. */
export function shortPrimeName(label: string): string {
  return (
    label
      .replace(/\s*\bPrime\b/i, "")
      .replace(/\b(Chassis|Systems|Neuroptics|Harness|Wings) Blueprint$/i, "$1")
      // French: "Lavos Prime - Systèmes (Schéma)".
      .replace(/^(.+ - [^()]+?)\s*\([^()]*\)$/, "$1")
      .trim()
  );
}

/** Chance of a wanted reward when the whole squad opens the same relic. */
export function squadChance(chance: number, squadSize: number): number {
  return 1 - Math.pow(1 - Math.min(1, Math.max(0, chance)), Math.max(1, squadSize));
}

export function totalPlanCount(counts: Partial<PlanCounts> | undefined): number {
  return RELIC_QUALITY_MODES.reduce((sum, quality) => sum + (counts?.[quality] ?? 0), 0);
}

/** Copies left once the session's openings are taken off. */
export function withoutOpened(
  owned: Readonly<Record<string, PlanCounts | undefined>>,
  openings: readonly RelicPlanOpening[],
): Record<string, PlanCounts | undefined> {
  const left = { ...owned };
  for (const { relic, quality } of openings) {
    const counts = relic ? left[relic] : undefined;
    if (!relic || !quality || !counts || counts[quality] <= 0) continue;
    left[relic] = { ...counts, [quality]: counts[quality] - 1 };
  }
  return left;
}

/** Parts taken from the session's openings, by part key. */
export function pickedParts(openings: readonly RelicPlanOpening[]): Map<string, number> {
  const picked = new Map<string, number>();
  for (const opening of openings) {
    if (!opening.picked) continue;
    const key = planPartKey(opening.picked);
    picked.set(key, (picked.get(key) ?? 0) + 1);
  }
  return picked;
}

/** Part keys still to get after the session's openings. */
export function wantedPartKeys(
  parts: readonly RelicPlanPart[],
  openings: readonly RelicPlanOpening[],
): Set<string> {
  const picked = pickedParts(openings);
  const wanted = new Set<string>();
  for (const { uniqueName, need } of parts) {
    const key = planPartKey(uniqueName);
    if (need > (picked.get(key) ?? 0)) wanted.add(key);
  }
  return wanted;
}

function rewardsIn<R extends PlanReward>(
  group: PlanRelicGroup<R>,
  quality: RelicQuality,
  wanted: ReadonlySet<string>,
): R[] {
  if (wanted.size === 0) return [];
  return (group.qualities[quality]?.rewards ?? []).filter(
    (reward) => !!reward.uniqueName && wanted.has(planPartKey(reward.uniqueName)),
  );
}

function summedChance(rewards: readonly PlanReward[]): number {
  return rewards.reduce((sum, reward) => sum + reward.chance / 100, 0);
}

export interface PlanQueueEntry<G extends PlanRelicGroup<R>, R extends PlanReward = PlanReward> {
  group: G;
  /** The refinement to open: the one held with the best chance. */
  quality: RelicQuality;
  counts: PlanCounts;
  left: number;
  mine: R[];
  friends: R[];
  /** Chance of one of this player's parts; of a friend's where the relic has no other use. */
  chance: number;
}

interface PlanQueueInput<G> {
  groups: Iterable<G>;
  owned: Readonly<Record<string, PlanCounts | undefined>>;
  wanted: ReadonlySet<string>;
  friendsWant?: ReadonlySet<string>;
  excluded?: ReadonlySet<string>;
  /** "Omnia" and null take every era. */
  fissure: string | null;
  squadSize: number;
  order?: readonly string[] | null;
}

/** The held relics worth opening, best first. One that only helps a friend always comes
 *  after those with a part for this player. */
export function planQueue<G extends PlanRelicGroup<R>, R extends PlanReward = PlanReward>(
  input: PlanQueueInput<G & PlanRelicGroup<R>>,
): PlanQueueEntry<G, R>[] {
  const { owned, wanted, excluded, fissure, squadSize } = input;
  const friendsWant = input.friendsWant ?? new Set<string>();
  const anyTier = fissure === null || fissure === OMNIA_FISSURE;
  const entries: Array<PlanQueueEntry<G, R> & { worth: number }> = [];

  for (const group of input.groups) {
    if (!(PLAN_TIERS as readonly string[]).includes(group.tier)) continue;
    if (!anyTier && group.tier !== fissure) continue;
    const counts = owned[group.key];
    const left = totalPlanCount(counts);
    if (!counts || left <= 0 || excluded?.has(group.key)) continue;

    let best: (PlanQueueEntry<G, R> & { worth: number }) | null = null;
    for (const quality of RELIC_QUALITY_MODES) {
      if (counts[quality] <= 0) continue;
      const mine = rewardsIn<R>(group, quality, wanted);
      const friends = rewardsIn<R>(group, quality, friendsWant);
      if (mine.length === 0 && friends.length === 0) continue;
      const own = summedChance(mine);
      const theirs = summedChance(friends);
      const worth = own + FRIEND_WEIGHT * theirs;
      if (best && worth <= best.worth) continue;
      const chance = squadChance(mine.length > 0 ? own : theirs, squadSize);
      best = { group, quality, counts, left, mine, friends, chance, worth };
    }
    if (best) entries.push(best);
  }

  const ranks = input.order ? new Map(input.order.map((key, index) => [key, index])) : null;
  const rankOf = (entry: PlanQueueEntry<G, R>): number =>
    ranks?.get(entry.group.key) ?? Number.MAX_SAFE_INTEGER;
  return entries
    .sort(
      (a, b) =>
        Number(a.mine.length === 0) - Number(b.mine.length === 0) ||
        (ranks ? rankOf(a) - rankOf(b) : 0) ||
        b.worth - a.worth ||
        a.group.key.localeCompare(b.group.key, "en", { numeric: true }),
    )
    .map(({ worth: _worth, ...entry }) => entry);
}

function keyList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const keys = raw.filter(
    (key): key is string =>
      typeof key === "string" && key.length > 0 && key.length <= MAX_KEY_LENGTH,
  );
  return [...new Set(keys)].slice(0, MAX_RELIC_KEYS);
}

function planPart(raw: unknown): RelicPlanPart | null {
  const { uniqueName, need } = asRecord(raw) ?? {};
  if (typeof uniqueName !== "string" || !uniqueName.startsWith("/Lotus/")) return null;
  if (uniqueName.length > MAX_UNIQUE_NAME_LENGTH) return null;
  if (typeof need !== "number" || !Number.isInteger(need) || need <= 0) return null;
  return { uniqueName, need: Math.min(MAX_NEED, need) };
}

export function normalizePlanSquadSize(raw: unknown): number {
  const size = Number(raw);
  return Number.isInteger(size) && size >= MIN_SQUAD_SIZE && size <= MAX_SQUAD_SIZE
    ? size
    : MIN_SQUAD_SIZE;
}

/** The tab's plan as main takes it; null for anything that is not one. */
export function normalizeRelicPlanPush(raw: unknown): RelicPlanPush | null {
  const plan = asRecord(raw);
  if (!plan || !Array.isArray(plan.parts)) return null;
  return {
    showInGame: plan.showInGame === true,
    share: plan.share === true,
    countFriends: plan.countFriends === true,
    squadSize: normalizePlanSquadSize(plan.squadSize),
    parts: plan.parts
      .slice(0, MAX_PARTS)
      .map(planPart)
      .filter((part): part is RelicPlanPart => part !== null),
    excluded: keyList(plan.excluded),
    order: Array.isArray(plan.order) ? keyList(plan.order) : null,
  };
}
