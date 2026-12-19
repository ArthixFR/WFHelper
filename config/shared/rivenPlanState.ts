// Saved riven plans: one per weapon, the one the roll overlay follows, and the
// pool corrections a player made where DE's export could not settle a trait.

import {
  RIVEN_LAYOUTS,
  isRivenGrade,
  layoutShape,
  type PlannerWeapon,
  type PoolState,
  type RivenLayout,
  type RivenPlan,
} from "./rivenOdds";

type PoolOverride = { positive?: PoolState; negative?: PoolState };
export type PoolOverrides = Record<string, PoolOverride>;

export interface RivenPlannerEntry {
  weapon: string;
  plan: RivenPlan;
  overrides: PoolOverrides;
}

export interface RivenPlannerState {
  /** The plan edited last, by English weapon name: the one the roll overlay checks. */
  active: string | null;
  /** The roll overlay checks new cards against the active plan. */
  follow: boolean;
  /** Play the notification sound when a rolled card meets the active plan. */
  ding: boolean;
  entries: Record<string, RivenPlannerEntry>;
}

const MAX_ENTRIES = 200;
const MAX_TAG_LENGTH = 80;
const MAX_SLOT_OPTIONS = 40;

export function defaultRivenPlan(layout: RivenLayout = "3p1n"): RivenPlan {
  const { positives } = layoutShape(layout);
  return {
    layout,
    positives: Array.from({ length: positives }, () => []),
    negatives: [],
    spliceGrade: null,
    lock: null,
    cycles: 0,
    hasLayout: false,
  };
}

export function emptyPlannerState(): RivenPlannerState {
  return { active: null, follow: true, ding: true, entries: {} };
}

/** The weapon with a player's corrections laid over the export's pool. */
export function applyOverrides(weapon: PlannerWeapon, overrides: PoolOverrides): PlannerWeapon {
  if (Object.keys(overrides).length === 0) return weapon;
  return {
    ...weapon,
    traits: weapon.traits.map((trait) => {
      const fix = overrides[trait.tag];
      return fix
        ? {
            ...trait,
            positive: fix.positive ?? trait.positive,
            negative: fix.negative ?? trait.negative,
          }
        : trait;
    }),
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function tagList(value: unknown, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !item || item.length > MAX_TAG_LENGTH) continue;
    if (!out.includes(item)) out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

function isPoolState(value: unknown): value is PoolState {
  return value === "allowed" || value === "excluded" || value === "unresolved";
}

function sanitizeRivenPlan(raw: unknown): RivenPlan | null {
  if (!isObject(raw)) return null;
  const layout = RIVEN_LAYOUTS.find((l) => l === raw.layout);
  if (!layout) return null;
  const { positives: slots, negative } = layoutShape(layout);
  const rawSlots = Array.isArray(raw.positives) ? raw.positives : [];
  const positives = Array.from({ length: slots }, (_, i) => tagList(rawSlots[i], MAX_SLOT_OPTIONS));
  let lock: RivenPlan["lock"] = null;
  if (isObject(raw.lock)) {
    const slot = raw.lock.slot;
    const valid =
      typeof slot === "number" &&
      Number.isInteger(slot) &&
      (slot < slots || (slot === 3 && negative));
    if (valid && slot >= 0) {
      lock = { slot, grade: isRivenGrade(raw.lock.grade) ? raw.lock.grade : null };
    }
  }
  const cycles = typeof raw.cycles === "number" && Number.isFinite(raw.cycles) ? raw.cycles : 0;
  return {
    layout,
    positives,
    negatives: negative ? tagList(raw.negatives, MAX_SLOT_OPTIONS) : [],
    spliceGrade: isRivenGrade(raw.spliceGrade) ? raw.spliceGrade : null,
    lock,
    cycles: Math.max(0, Math.min(999, Math.floor(cycles))),
    hasLayout: raw.hasLayout === true,
  };
}

function sanitizeOverrides(raw: unknown): PoolOverrides {
  const out: PoolOverrides = {};
  if (!isObject(raw)) return out;
  for (const [tag, value] of Object.entries(raw).slice(0, MAX_SLOT_OPTIONS * 2)) {
    if (!tag || tag.length > MAX_TAG_LENGTH || !isObject(value)) continue;
    const fix: PoolOverride = {};
    if (isPoolState(value.positive)) fix.positive = value.positive;
    if (isPoolState(value.negative)) fix.negative = value.negative;
    if (fix.positive || fix.negative) out[tag] = fix;
  }
  return out;
}

export function sanitizePlannerEntry(raw: unknown): RivenPlannerEntry | null {
  if (!isObject(raw)) return null;
  const weapon = typeof raw.weapon === "string" ? raw.weapon.trim() : "";
  const plan = sanitizeRivenPlan(raw.plan);
  if (!weapon || weapon.length > 120 || !plan) return null;
  return { weapon, plan, overrides: sanitizeOverrides(raw.overrides) };
}

export function sanitizePlannerState(raw: unknown): RivenPlannerState {
  const state = emptyPlannerState();
  if (!isObject(raw)) return state;
  if (isObject(raw.entries)) {
    for (const value of Object.values(raw.entries).slice(0, MAX_ENTRIES)) {
      const entry = sanitizePlannerEntry(value);
      if (entry) state.entries[entry.weapon] = entry;
    }
  }
  if (typeof raw.active === "string" && state.entries[raw.active]) state.active = raw.active;
  state.follow = raw.follow !== false;
  state.ding = raw.ding !== false;
  return state;
}
