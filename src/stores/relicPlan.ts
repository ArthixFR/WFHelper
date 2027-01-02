// The relic plan: the player's goals and choices, what main saw of them in game, and the
// view both make together. Main gets the goals from here whichever tab is open.

import { derived, get, writable, type Readable } from "svelte/store";

import { aggregateComponentOwnership } from "../../config/shared/componentOwnership.js";
import { withoutFoundryPending } from "../../config/shared/foundryPending.js";
import { asRecord } from "../../config/shared/objectValidation.js";
import {
  EMPTY_RELIC_PLAN_STATE,
  normalizePlanSquadSize,
  OMNIA_FISSURE,
  pickedParts,
  PLAN_TIERS,
  planPartKey,
  planQueue,
  withoutOpened,
  type PlanQueueEntry,
  type RelicPlanPush,
  type RelicPlanState,
} from "../../config/shared/relicPlan.js";
import { invoke, on, send } from "../lib/ipc.js";
import { readStoredJson, writeStorage } from "../lib/persistence.js";
import {
  buildPlanGoals,
  PLAN_SORT_MODES,
  planNeeds,
  sortPlanRelics,
  type PlanGoalView,
  type PlanPartView,
  type PlanRelicRow,
  type PlanSortMode,
  type RelicPlanGoal,
} from "../lib/relic/relicPlan.js";
import { foundryData, inventoryData, itemDb } from "./data.js";
import { relicDb, relicOwnedCounts } from "./relics.js";
import type { ItemDbEntry, RawInventoryData } from "../types/inventory.js";
import type { OwnedCounts, RelicDatabase, RelicGroup, RelicReward } from "../types/relics.js";

const STORAGE_KEY = "wf_relic_plan";
const MAX_GOALS = 60;
export const MAX_SETS_PER_GOAL = 9;
const PUSH_DELAY_MS = 250;

export const PLAN_FISSURES = [...PLAN_TIERS, OMNIA_FISSURE] as const;
export type PlanFissure = (typeof PLAN_FISSURES)[number];

interface RelicPlanSettings {
  goals: RelicPlanGoal[];
  /** Relics the player would rather keep, by group key. */
  excluded: string[];
  sort: PlanSortMode;
  descending: boolean;
  manual: string[];
  grouped: boolean;
  /** Era shown in the list; "all" shows the four. */
  tier: string;
  fissure: PlanFissure;
  squadSize: number;
  showInGame: boolean;
  share: boolean;
  countFriends: boolean;
}

const DEFAULTS: RelicPlanSettings = {
  goals: [],
  excluded: [],
  sort: "chance",
  descending: true,
  manual: [],
  grouped: true,
  tier: "all",
  fissure: "Lith",
  squadSize: 1,
  showInGame: true,
  share: false,
  countFriends: true,
};

const strings = (raw: unknown): string[] =>
  Array.isArray(raw)
    ? [...new Set(raw.filter((entry): entry is string => typeof entry === "string"))]
    : [];

function oneOf<T extends string>(raw: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.find((value) => value === raw) ?? fallback;
}

export function normalizePlanSettings(raw: unknown): RelicPlanSettings {
  const saved = asRecord(raw) ?? {};
  const flag = (key: "descending" | "grouped" | "showInGame" | "share" | "countFriends") =>
    typeof saved[key] === "boolean" ? saved[key] : DEFAULTS[key];
  const goals = new Map<string, number>();
  for (const entry of Array.isArray(saved.goals) ? saved.goals : []) {
    const { root, count } = asRecord(entry) ?? {};
    if (typeof root !== "string" || !root || goals.size >= MAX_GOALS) continue;
    const sets = Number.isInteger(count) ? (count as number) : 1;
    goals.set(root, Math.min(MAX_SETS_PER_GOAL, Math.max(1, sets)));
  }
  return {
    goals: [...goals].map(([root, count]) => ({ root, count })),
    excluded: strings(saved.excluded),
    sort: oneOf(saved.sort, PLAN_SORT_MODES, DEFAULTS.sort),
    descending: flag("descending"),
    manual: strings(saved.manual),
    grouped: flag("grouped"),
    tier: oneOf(saved.tier, ["all", ...PLAN_TIERS], DEFAULTS.tier),
    fissure: oneOf(saved.fissure, PLAN_FISSURES, DEFAULTS.fissure),
    squadSize: normalizePlanSquadSize(saved.squadSize),
    showInGame: flag("showInGame"),
    share: flag("share"),
    countFriends: flag("countFriends"),
  };
}

const settings = writable<RelicPlanSettings>(
  readStoredJson(STORAGE_KEY, normalizePlanSettings, () => ({ ...DEFAULTS })),
);

export const relicPlanSettings: Readable<RelicPlanSettings> = { subscribe: settings.subscribe };

export function patchRelicPlan(patch: Partial<RelicPlanSettings>): void {
  const next = normalizePlanSettings({ ...get(settings), ...patch });
  writeStorage(STORAGE_KEY, JSON.stringify(next));
  settings.set(next);
}

/** Zero takes the set out; a new one goes last. */
export function setPlanGoal(root: string, count: number): void {
  const { goals } = get(settings);
  const rest = goals.filter((goal) => goal.root !== root);
  if (count <= 0) patchRelicPlan({ goals: rest });
  else if (rest.length === goals.length) patchRelicPlan({ goals: [...goals, { root, count }] });
  else {
    patchRelicPlan({ goals: goals.map((goal) => (goal.root === root ? { root, count } : goal)) });
  }
}

export function toggleExcludedRelic(key: string): void {
  const { excluded } = get(settings);
  patchRelicPlan({
    excluded: excluded.includes(key)
      ? excluded.filter((entry) => entry !== key)
      : [...excluded, key],
  });
}

const live = writable<RelicPlanState>(EMPTY_RELIC_PLAN_STATE);
/** Openings, friends and the running fissure, as main last told them. */
export const relicPlanState: Readable<RelicPlanState> = { subscribe: live.subscribe };

export async function correctOpening(id: number, picked: string | null): Promise<void> {
  live.set(await invoke("correctRelicOpening", id, picked));
}

export async function forgetOpening(id: number): Promise<void> {
  live.set(await invoke("forgetRelicOpening", id));
}

type PlanEntry = PlanQueueEntry<RelicGroup, RelicReward>;

export interface RelicPlanView {
  goals: PlanGoalView[];
  needs: Map<string, PlanPartView>;
  /** Held relics with a missing part, kept ones included, in the chosen order. */
  relics: PlanRelicRow[];
  /** What to open in the chosen fissure, best first. */
  queue: PlanEntry[];
  /** Copies held after the session's openings. */
  owned: OwnedCounts;
}

interface Holdings {
  ownership: ReadonlyMap<string, number>;
  foundry: string[];
}

/** Whatever the "hide foundry claims" setting says, a blueprint at work is one copy. */
const holdings = derived(
  [inventoryData, itemDb, foundryData],
  ([$inventory, $itemDb, $foundry]: [
    RawInventoryData | null,
    Record<string, ItemDbEntry>,
    { building: Array<{ productUniqueName?: string | null }> },
  ]): Holdings => ({
    ownership: $inventory
      ? aggregateComponentOwnership(
          withoutFoundryPending(
            $inventory,
            (uniqueName) => $itemDb[uniqueName]?.reusableBlueprint === true,
          ),
        )
      : new Map<string, number>(),
    foundry: $foundry.building.flatMap((build) => build.productUniqueName ?? []),
  }),
);

interface PlanBase {
  settings: RelicPlanSettings;
  itemDb: Record<string, ItemDbEntry>;
  relicDb: RelicDatabase;
  relics: OwnedCounts;
  holdings: Holdings;
}

const planBase = derived(
  [settings, itemDb, relicDb, relicOwnedCounts, holdings],
  ([$settings, $itemDb, $relicDb, $relics, $holdings]): PlanBase | null =>
    $relicDb && $settings.goals.length > 0
      ? {
          settings: $settings,
          itemDb: $itemDb,
          relicDb: $relicDb,
          relics: $relics,
          holdings: $holdings,
        }
      : null,
);

function goalViews(base: PlanBase, state: RelicPlanState, odds: boolean): PlanGoalView[] {
  return buildPlanGoals({
    goals: base.settings.goals,
    itemDb: base.itemDb,
    relicDb: base.relicDb,
    ownership: base.holdings.ownership,
    foundry: base.holdings.foundry,
    picked: pickedParts(state.openings),
    relics: withoutOpened(base.relics, state.openings),
    excluded: new Set(base.settings.excluded),
    squadSize: base.settings.squadSize,
    odds,
  });
}

function relicRows(
  base: PlanBase,
  owned: OwnedCounts,
  goals: readonly PlanGoalView[],
  needs: ReadonlyMap<string, PlanPartView>,
): PlanRelicRow[] {
  const { excluded, sort, descending, manual, squadSize } = base.settings;
  const kept = new Set(excluded);
  const rows = planQueue<RelicGroup, RelicReward>({
    groups: Object.values(base.relicDb.groups),
    owned,
    wanted: new Set(needs.keys()),
    fissure: null,
    squadSize,
  }).map(({ group, counts, left, quality, mine, chance }) => ({
    group,
    counts,
    left,
    quality,
    rewards: mine,
    chance,
    excluded: kept.has(group.key),
  }));
  return sortPlanRelics(rows, goals, sort, descending, manual);
}

/** Null without a goal, or before the relic data came. */
export const relicPlanView = derived([planBase, live], ([$base, $state]): RelicPlanView | null => {
  if (!$base) return null;
  const owned = withoutOpened($base.relics, $state.openings) as OwnedCounts;
  const goals = goalViews($base, $state, true);
  const needs = planNeeds(goals);
  const relics = relicRows($base, owned, goals, needs);
  const { countFriends, excluded, fissure, squadSize } = $base.settings;
  const friendsWant = countFriends
    ? $state.friends.flatMap(({ parts }) => parts.map((part) => part.uniqueName ?? ""))
    : [];
  const queue = planQueue<RelicGroup, RelicReward>({
    groups: Object.values($base.relicDb.groups),
    owned,
    wanted: new Set(needs.keys()),
    friendsWant: new Set(friendsWant.map(planPartKey)),
    excluded: new Set(excluded),
    fissure,
    squadSize,
    order: openingOrder($base.settings, relics),
  });
  return { goals, needs, relics, queue, owned };
});

/** Null lets the chance decide, friends' parts included. */
function openingOrder(
  { sort, descending }: RelicPlanSettings,
  relics: readonly PlanRelicRow[],
): string[] | null {
  return sort === "chance" && descending ? null : relics.map(({ group }) => group.key);
}

/** What main needs of the plan. The openings are main's own, so they are left out here. */
function planPush(base: PlanBase | null, current: RelicPlanSettings): RelicPlanPush {
  const { showInGame, share, countFriends, squadSize, excluded } = current;
  const shared = { showInGame, share, countFriends, squadSize, excluded };
  if (!base) return { ...shared, parts: [], order: null };
  const goals = goalViews(base, EMPTY_RELIC_PLAN_STATE, false);
  const needs = planNeeds(goals);
  const relics = relicRows(base, base.relics, goals, needs);
  return {
    ...shared,
    parts: [...needs.values()].map(({ uniqueName, missing }) => ({ uniqueName, need: missing })),
    order: openingOrder(current, relics),
  };
}

/** Keeps the plan in step with main and with the other windows. Only the main window
 *  sends it, or a pop-out with older data would take turns with it. */
export function startRelicPlanSync(ownsPlan: boolean): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let sent = "";
  const push = (): void => {
    timer = null;
    // Before the relic data is there, the parts would read as an empty plan.
    if (get(settings).goals.length > 0 && !get(relicDb)) return;
    const plan = planPush(get(planBase), get(settings));
    const text = JSON.stringify(plan);
    if (text === sent) return;
    sent = text;
    send("relic-plan:set", plan);
  };
  const schedule = (): void => {
    timer ??= setTimeout(push, PUSH_DELAY_MS);
  };
  let fissure: string | null = null;
  const receive = (state: RelicPlanState): void => {
    live.set(state);
    // Follows the game into a fissure, and leaves the player's own pick alone after that.
    const entered = PLAN_FISSURES.find((name) => name === state.fissure);
    if (ownsPlan && entered && entered !== fissure) patchRelicPlan({ fissure: entered });
    fissure = state.fissure;
  };
  const onStorage = (event: StorageEvent): void => {
    if (event.key !== STORAGE_KEY && event.key !== null) return;
    settings.set(readStoredJson(STORAGE_KEY, normalizePlanSettings, () => ({ ...DEFAULTS })));
  };
  window.addEventListener("storage", onStorage);
  const stops = [
    () => window.removeEventListener("storage", onStorage),
    on("relic-plan-state", receive),
    ...(ownsPlan ? [planBase.subscribe(schedule), settings.subscribe(schedule)] : []),
  ];
  let stopped = false;
  void invoke("getRelicPlanState").then((state) => {
    if (!stopped && state) receive(state);
  });
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    for (const stop of stops) stop();
  };
}
