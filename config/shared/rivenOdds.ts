// Expected rolls and Kuva to reach a riven target, shared by the planner tab and
// the roll overlay. A free cycle picks one of four layouts evenly, draws positives
// without replacement, then a negative from the curses left; a lock or a splice
// keeps the layout. Roll quality is uniform, so "grade or better" is a fixed chance.

export type PoolState = "allowed" | "excluded" | "unresolved";
export type RivenLayout = "2p0n" | "2p1n" | "3p0n" | "3p1n";

export const RIVEN_LAYOUTS: readonly RivenLayout[] = ["2p0n", "2p1n", "3p0n", "3p1n"];

export function layoutShape(layout: RivenLayout): { positives: number; negative: boolean } {
  return { positives: layout.startsWith("3") ? 3 : 2, negative: layout.endsWith("1n") };
}

export const RIVEN_GRADES = ["S", "A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "F"] as const;
type RivenGrade = (typeof RIVEN_GRADES)[number];

const GRADE_FLOOR: Readonly<Record<RivenGrade, number>> = {
  S: 9.5,
  "A+": 7.5,
  A: 5.5,
  "A-": 3.5,
  "B+": 1.5,
  B: -1.5,
  "B-": -3.5,
  "C+": -5.5,
  C: -7.5,
  "C-": -9.5,
  F: -10,
};

export function isRivenGrade(value: unknown): value is RivenGrade {
  return typeof value === "string" && (RIVEN_GRADES as readonly string[]).includes(value);
}

/** Chance one fresh trait lands on `grade` or better. Negatives are graded so
 *  that a milder penalty scores higher, which keeps "or better" meaningful. */
export function gradeChance(grade: RivenGrade | null): number {
  return grade ? (10 - GRADE_FLOOR[grade]) / 20 : 1;
}

/** A negative's grade read as raw roll strength, the scale a splice keeps. */
function mirrorGrade(grade: string | null | undefined): string | null {
  if (!isRivenGrade(grade)) return null;
  return RIVEN_GRADES[RIVEN_GRADES.length - 1 - RIVEN_GRADES.indexOf(grade)];
}

function gradeAtLeast(actual: string | null | undefined, min: RivenGrade | null): boolean {
  if (!min) return true;
  if (!isRivenGrade(actual)) return false;
  return RIVEN_GRADES.indexOf(actual) <= RIVEN_GRADES.indexOf(min);
}

/** Price of the next cycle after 0, 1, ... 9+ cycles; a manual lock doubles it. */
const CYCLE_KUVA: readonly number[] = [900, 1000, 1200, 1400, 1700, 2000, 2350, 2750, 3150, 3500];
const LOCKED_KUVA_FACTOR = 2;
/** Unconfirmed by DE: each of the four layouts is assumed equally likely. */
const FREE_LAYOUT_CHANCE = 0.25;
/** Up to this many unresolved pool entries are enumerated every way; past it
 *  only the all-in and all-out pools are, which keeps the planner interactive. */
const MAX_UNRESOLVED = 4;

export interface PlannerTrait {
  tag: string;
  name: string;
  positive: PoolState;
  negative: PoolState;
  /** Printed on older rivens but no longer rolled: it survives only while locked. */
  vintage: boolean;
}

export interface PlannerSplice {
  tag: string;
  name: string;
  /** Ingredient pairs; either one makes this trait. */
  recipes: ReadonlyArray<readonly [string, string]>;
}

export interface PlannerWeapon {
  name: string;
  rivenType: string;
  traits: PlannerTrait[];
  splices: PlannerSplice[];
}

interface RivenPlanLock {
  /** 0-2 for a positive slot, 3 for the negative. The slot must hold one trait. */
  slot: number;
  grade: RivenGrade | null;
}

export interface RivenPlan {
  layout: RivenLayout;
  /** Acceptable traits per positive slot. An empty slot takes anything rollable. */
  positives: string[][];
  /** Acceptable negatives; empty takes any. Ignored by layouts without one. */
  negatives: string[];
  /** Grade the spliced trait must reach; it keeps the better ingredient's roll. */
  spliceGrade: RivenGrade | null;
  lock: RivenPlanLock | null;
  /** Cycles already spent on this riven; the price ramps over the first ten. */
  cycles: number;
  /** The riven already shows the target layout. */
  hasLayout: boolean;
}

export interface Interval {
  min: number;
  max: number;
}

type StageKind = "layout" | "splice" | "lock" | "final";
type StageRoute =
  | "free"
  | "holdNegative"
  | "holdPositive"
  | "spliceHeld"
  | "pairFree"
  | "pairHeld"
  | "ingredientFree"
  | "ingredientHeld"
  | "vintage";

export interface StageResult {
  kind: StageKind;
  route: StageRoute;
  /** Trait held by a manual lock during this stage, when one is. */
  holder: string | null;
  /** Whether that lock sits on the negative; any negative then keeps the layout. */
  holderNegative: boolean;
  chance: Interval;
  rolls: Interval;
  kuva: Interval;
  locked: boolean;
}

export type PlanProblem =
  | "slotEmpty"
  | "noNegatives"
  | "twoSplices"
  | "spliceUnavailable"
  | "lockNotSingle"
  | "lockOnSplice"
  | "vintageNeedsLock"
  | "impossible";

interface PlanResult {
  ok: boolean;
  problem: PlanProblem | null;
  stages: StageResult[];
  rolls: Interval;
  kuva: Interval;
  /** Per-roll chance of the final stage. */
  finalChance: Interval;
  /** Final-stage rolls for a 50% and a 90% chance. */
  attempts50: Interval;
  attempts90: Interval;
  /** The pool has entries the export could not settle; results span both. */
  uncertain: boolean;
}

interface Pool {
  pos: ReadonlySet<string>;
  neg: ReadonlySet<string>;
}

export function choose(n: number, k: number): number {
  if (k < 0 || n < 0 || k > n) return 0;
  let out = 1;
  for (let i = 1; i <= k; i++) out = (out * (n - k + i)) / i;
  return Math.round(out);
}

function* combinations<T>(items: readonly T[], size: number, start = 0): Generator<T[]> {
  if (size === 0) {
    yield [];
    return;
  }
  for (let i = start; i <= items.length - size; i++) {
    for (const rest of combinations(items, size - 1, i + 1)) yield [items[i], ...rest];
  }
}

/** Every pool the unresolved entries allow, or its two extremes past the cap. */
function enumeratePools(weapon: PlannerWeapon): Pool[] {
  const pos = new Set<string>();
  const neg = new Set<string>();
  const open: Array<{ tag: string; positive: boolean }> = [];
  for (const trait of weapon.traits) {
    if (trait.positive === "allowed") pos.add(trait.tag);
    if (trait.negative === "allowed") neg.add(trait.tag);
    if (trait.positive === "unresolved") open.push({ tag: trait.tag, positive: true });
    if (trait.negative === "unresolved") open.push({ tag: trait.tag, positive: false });
  }
  if (open.length > MAX_UNRESOLVED) {
    const all = { pos: new Set(pos), neg: new Set(neg) };
    for (const entry of open) (entry.positive ? all.pos : all.neg).add(entry.tag);
    return [{ pos, neg }, all];
  }
  const varied = open;
  const pools: Pool[] = [];
  for (let mask = 0; mask < 1 << varied.length; mask++) {
    const p = new Set(pos);
    const n = new Set(neg);
    varied.forEach((entry, bit) => {
      if (mask & (1 << bit)) (entry.positive ? p : n).add(entry.tag);
    });
    pools.push({ pos: p, neg: n });
  }
  return pools;
}

/** The state of one roll: positives drawn plus held ones, and the negative. */
interface Draw {
  /** Positive traits on the card, held ones included. */
  positives: readonly string[];
  negative: string | null;
}

interface DrawSetup {
  positives: number;
  negative: boolean;
  /** Positive traits that stay on the card (a splice, a held positive). */
  fixed: readonly string[];
  /** A negative held by a manual lock. */
  heldNegative: string | null;
}

/** Expected values of `fn` over one cycle's random traits, layout already set. */
function expectVector(
  pool: Pool,
  setup: DrawSetup,
  size: number,
  fn: (draw: Draw) => readonly number[],
): number[] {
  const sum = new Array<number>(size).fill(0);
  const add = (values: readonly number[], weight: number): void => {
    for (let i = 0; i < size; i++) sum[i] += values[i] * weight;
  };
  const fixed = new Set(setup.fixed);
  const drawable = [...pool.pos].filter((t) => !fixed.has(t) && t !== setup.heldNegative);
  const draws = setup.positives - setup.fixed.length;
  const total = choose(drawable.length, draws);
  if (draws < 0 || total === 0) return sum;
  for (const drawn of combinations(drawable, draws)) {
    const positives = [...setup.fixed, ...drawn];
    if (!setup.negative) {
      add(fn({ positives, negative: null }), 1);
    } else if (setup.heldNegative) {
      add(fn({ positives, negative: setup.heldNegative }), 1);
    } else {
      const taken = new Set(positives);
      const curses = [...pool.neg].filter((t) => !taken.has(t));
      for (const curse of curses) add(fn({ positives, negative: curse }), 1 / curses.length);
    }
  }
  return sum.map((v) => v / total);
}

function expectOver(pool: Pool, setup: DrawSetup, fn: (draw: Draw) => number): number {
  return expectVector(pool, setup, 1, (d) => [fn(d)])[0];
}

/** Unordered distinct trait sets that fill every slot once. */
function slotFillings(slots: readonly (readonly string[])[]): string[][] {
  const seen = new Map<string, string[]>();
  const walk = (index: number, picked: string[]): void => {
    if (index === slots.length) {
      const sorted = [...picked].sort();
      seen.set(sorted.join("\u0000"), sorted);
      return;
    }
    for (const option of slots[index]) {
      if (picked.includes(option)) continue;
      picked.push(option);
      walk(index + 1, picked);
      picked.pop();
    }
  };
  walk(0, []);
  return [...seen.values()];
}

interface PlanShape {
  positives: number;
  negative: boolean;
  splice: string | null;
  lockTag: string | null;
  lockNegative: boolean;
  lockVintage: boolean;
}

/** Chance one cycle in this setup lands the whole target. */
function finalChance(pool: Pool, plan: RivenPlan, setup: DrawSetup, layoutWeight: number): number {
  const fixed = new Set(setup.fixed);
  const drawable = [...pool.pos].filter((t) => !fixed.has(t) && t !== setup.heldNegative);
  const drawableSet = new Set(drawable);
  const draws = setup.positives - setup.fixed.length;
  const total = choose(drawable.length, draws);
  if (draws < 0 || total === 0) return 0;
  const anyOption = [...drawable, ...setup.fixed];
  const slots = plan.positives.map((slot) => (slot.length ? slot : anyOption));
  const accepted = plan.negatives.length ? new Set(plan.negatives) : null;
  let sum = 0;
  for (const filling of slotFillings(slots)) {
    if (!setup.fixed.every((t) => filling.includes(t))) continue;
    const drawn = filling.filter((t) => !fixed.has(t));
    if (drawn.length !== draws || !drawn.every((t) => drawableSet.has(t))) continue;
    let factor = 1;
    if (setup.negative) {
      if (setup.heldNegative) {
        factor = !accepted || accepted.has(setup.heldNegative) ? 1 : 0;
      } else {
        const curses = [...pool.neg].filter((t) => !filling.includes(t));
        factor = curses.length
          ? curses.filter((t) => !accepted || accepted.has(t)).length / curses.length
          : 0;
      }
    }
    sum += factor;
  }
  return (layoutWeight * sum) / total;
}

interface Running {
  /** Probability mass by cycles spent, capped where the price stops rising. */
  cycles: number[];
}

interface StageCost {
  rolls: number;
  kuva: number;
}

/** Runs a stage that succeeds with `chance` per cycle; returns its expected cost. */
function runStage(state: Running, chance: number, locked: boolean): StageCost {
  if (!(chance > 0)) return { rolls: Infinity, kuva: Infinity };
  const p = Math.min(1, chance);
  const factor = locked ? LOCKED_KUVA_FACTOR : 1;
  const cap = CYCLE_KUVA.length - 1;
  let alive = state.cycles.slice();
  const done = new Array<number>(cap + 1).fill(0);
  let rolls = 0;
  let kuva = 0;
  for (let step = 0; step < CYCLE_KUVA.length; step++) {
    const next = new Array<number>(cap + 1).fill(0);
    alive.forEach((mass, spent) => {
      if (mass === 0) return;
      rolls += mass;
      kuva += mass * CYCLE_KUVA[spent] * factor;
      const after = Math.min(spent + 1, cap);
      done[after] += mass * p;
      next[after] += mass * (1 - p);
    });
    alive = next;
  }
  const left = alive.reduce((a, b) => a + b, 0);
  if (left > 0) {
    rolls += left / p;
    kuva += (left / p) * CYCLE_KUVA[cap] * factor;
    done[cap] += left;
  }
  state.cycles = done;
  return { rolls, kuva };
}

/** Expected cost of a stage that runs only with probability `weight`. */
function runPartialStage(
  state: Running,
  chance: number,
  weight: number,
  locked: boolean,
): StageCost {
  if (weight <= 0) return { rolls: 0, kuva: 0 };
  const branch: Running = { cycles: state.cycles.slice() };
  const cost = runStage(branch, chance, locked);
  state.cycles = state.cycles.map((mass, i) => mass * (1 - weight) + branch.cycles[i] * weight);
  return { rolls: cost.rolls * weight, kuva: cost.kuva * weight };
}

function startingRun(cycles: number): Running {
  const out = new Array<number>(CYCLE_KUVA.length).fill(0);
  out[Math.max(0, Math.min(CYCLE_KUVA.length - 1, Math.floor(cycles) || 0))] = 1;
  return { cycles: out };
}

interface ScenarioStage {
  kind: StageKind;
  route: StageRoute;
  holder: string | null;
  holderNegative: boolean;
  chance: number;
  rolls: number;
  kuva: number;
  locked: boolean;
}

interface Holder {
  route: "holdNegative" | "holdPositive";
  tag: string;
}

/** A trait to lock only for its layout: off the recipes, and best off the other pool. */
function pickHolders(pool: Pool, shape: PlanShape, avoid: ReadonlySet<string>): Holder[] {
  const out: Holder[] = [];
  if (shape.negative) {
    const curses = [...pool.neg].filter((t) => !avoid.has(t));
    const tag = curses.find((t) => !pool.pos.has(t)) ?? curses[0];
    if (tag) out.push({ route: "holdNegative", tag });
  }
  const buffs = [...pool.pos].filter((t) => !avoid.has(t));
  const tag = buffs.find((t) => !pool.neg.has(t)) ?? buffs[0];
  if (tag) out.push({ route: "holdPositive", tag });
  return out;
}

function holderSetup(shape: PlanShape, holder: Holder | null, fixed: string[] = []): DrawSetup {
  return {
    positives: shape.positives,
    negative: shape.negative,
    fixed: holder?.route === "holdPositive" ? [...fixed, holder.tag] : fixed,
    heldNegative: holder?.route === "holdNegative" ? holder.tag : null,
  };
}

interface Plan2 {
  stages: ScenarioStage[];
  rolls: number;
  kuva: number;
  finalChance: number;
}

/** Cost of finding the layout first, when the riven may not show it yet. */
function layoutStage(state: Running, plan: RivenPlan): ScenarioStage | null {
  if (plan.hasLayout) return null;
  const cost = runStage(state, FREE_LAYOUT_CHANCE, false);
  return {
    kind: "layout",
    route: "free",
    holder: null,
    holderNegative: false,
    chance: FREE_LAYOUT_CHANCE,
    ...cost,
    locked: false,
  };
}

function presentTraits(draw: Draw): Set<string> {
  const out = new Set(draw.positives);
  if (draw.negative) out.add(draw.negative);
  return out;
}

/** Each ingredient that can roll on this pool, with the partners it pairs with. */
function partnerMap(pool: Pool, splice: PlannerSplice, exclude: ReadonlySet<string>) {
  const rollable = (t: string): boolean => !exclude.has(t) && (pool.pos.has(t) || pool.neg.has(t));
  const partners = new Map<string, Set<string>>();
  for (const [a, b] of splice.recipes) {
    if (!rollable(a) || !rollable(b)) continue;
    if (!partners.has(a)) partners.set(a, new Set());
    if (!partners.has(b)) partners.set(b, new Set());
    partners.get(a)!.add(b);
    partners.get(b)!.add(a);
  }
  return partners;
}

/** Ingredients that sit on the card beside a partner. */
function completePairs(draw: Draw, partners: Map<string, Set<string>>): Set<string> {
  const present = presentTraits(draw);
  const out = new Set<string>();
  for (const t of present) {
    const mates = partners.get(t);
    if (mates && [...mates].some((m) => present.has(m))) out.add(t);
  }
  return out;
}

interface SpliceOption {
  stages: ScenarioStage[];
  kuva: number;
  rolls: number;
  run: Running;
}

function spliceOptions(
  pool: Pool,
  plan: RivenPlan,
  shape: PlanShape,
  splice: PlannerSplice,
  start: Running,
  vintageHolder: Holder | null,
): SpliceOption[] {
  const miss = 1 - gradeChance(plan.spliceGrade);
  const exclude = new Set<string>(vintageHolder ? [vintageHolder.tag] : []);
  const partners = partnerMap(pool, splice, exclude);
  if (partners.size === 0) return [];
  const ingredients = new Set(partners.keys());
  const holders: Array<Holder | null> = vintageHolder
    ? [vintageHolder]
    : [null, ...pickHolders(pool, shape, ingredients)];
  const options: SpliceOption[] = [];

  for (const holder of holders) {
    const setup = holderSetup(shape, holder);
    const weight = holder ? 1 : FREE_LAYOUT_CHANCE;
    const held = holder !== null;
    const route = (free: StageRoute, hold: StageRoute): StageRoute =>
      vintageHolder ? "vintage" : held ? hold : free;

    // Both ingredients on one card, one of them at the grade.
    {
      const run: Running = { cycles: start.cycles.slice() };
      const stages: ScenarioStage[] = [];
      const pre = held && !vintageHolder ? layoutStage(run, plan) : null;
      if (pre) stages.push(pre);
      const chance =
        weight * expectOver(pool, setup, (d) => 1 - miss ** completePairs(d, partners).size);
      const cost = runStage(run, chance, held);
      stages.push({
        kind: "splice",
        route: route("pairFree", "pairHeld"),
        holder: holder?.tag ?? null,
        holderNegative: holder?.route === "holdNegative",
        chance,
        ...cost,
        locked: held,
      });
      options.push(summarize(stages, run));
    }

    // One ingredient at the grade, then lock it and wait for its partner.
    if (!vintageHolder) {
      const partnerChance = new Map<string, number>();
      for (const [ingredient, mates] of partners) {
        if (!pool.pos.has(ingredient)) continue;
        const locked: DrawSetup = {
          positives: shape.positives,
          negative: shape.negative,
          fixed: [ingredient],
          heldNegative: null,
        };
        partnerChance.set(
          ingredient,
          expectOver(pool, locked, (d) =>
            [...presentTraits(d)].some((t) => mates.has(t)) ? 1 : 0,
          ),
        );
      }
      const [found, unpaired, waiting] = expectVector(pool, setup, 3, (d) => {
        const buffs = d.positives.filter((t) => partnerChance.has(t));
        if (buffs.length === 0) return [0, 0, 0];
        const paired = completePairs(d, partners);
        const ready = buffs.filter((t) => paired.has(t)).length;
        const lone = buffs.filter((t) => !paired.has(t));
        // Some buff reaches the grade, but none that already has its partner.
        const loneOnly = miss ** ready - miss ** buffs.length;
        const best = Math.max(0, ...lone.map((t) => partnerChance.get(t) ?? 0));
        const stuck = loneOnly > 0 && best > 0 ? loneOnly : 0;
        return [1 - miss ** buffs.length, stuck, stuck > 0 ? stuck / best : 0];
      });
      const firstChance = weight * found;
      if (firstChance > 0) {
        const run: Running = { cycles: start.cycles.slice() };
        const stages: ScenarioStage[] = [];
        const pre = held ? layoutStage(run, plan) : null;
        if (pre) stages.push(pre);
        const first = runStage(run, firstChance, held);
        const share = unpaired / found;
        const meanWait = unpaired > 0 ? waiting / unpaired : 0;
        const second =
          meanWait > 0 ? runPartialStage(run, 1 / meanWait, share, true) : { rolls: 0, kuva: 0 };
        stages.push({
          kind: "splice",
          route: route("ingredientFree", "ingredientHeld"),
          holder: holder?.tag ?? null,
          holderNegative: holder?.route === "holdNegative",
          chance: firstChance,
          rolls: first.rolls + second.rolls,
          kuva: first.kuva + second.kuva,
          locked: held || share > 0,
        });
        options.push(summarize(stages, run));
      }
    }
  }
  return options.filter((o) => Number.isFinite(o.kuva));
}

function summarize(stages: ScenarioStage[], run: Running): SpliceOption {
  return {
    stages,
    run,
    rolls: stages.reduce((s, x) => s + x.rolls, 0),
    kuva: stages.reduce((s, x) => s + x.kuva, 0),
  };
}

/** Chance the lock's trait shows up, at its grade, in one cycle of this setup. */
function lockChance(pool: Pool, setup: DrawSetup, tag: string, negative: boolean): number {
  return expectOver(pool, setup, (d) =>
    negative ? (d.negative === tag ? 1 : 0) : d.positives.includes(tag) ? 1 : 0,
  );
}

function scenario(
  pool: Pool,
  plan: RivenPlan,
  shape: PlanShape,
  weapon: PlannerWeapon,
): Plan2 | PlanProblem {
  let run = startingRun(plan.cycles);
  const stages: ScenarioStage[] = [];
  const spliceInfo = shape.splice ? weapon.splices.find((s) => s.tag === shape.splice) : null;
  const vintageHolder: Holder | null =
    shape.lockTag && shape.lockVintage
      ? { route: shape.lockNegative ? "holdNegative" : "holdPositive", tag: shape.lockTag }
      : null;

  if (spliceInfo) {
    const options = spliceOptions(pool, plan, shape, spliceInfo, run, vintageHolder);
    if (options.length === 0) return "spliceUnavailable";
    const best = options.reduce((a, b) => (b.kuva < a.kuva ? b : a));
    stages.push(...best.stages);
    run = best.run;
  }

  const fixed = shape.splice ? [shape.splice] : [];
  const layoutHeld = Boolean(shape.splice);

  if (shape.lockTag && !shape.lockVintage) {
    const grade = gradeChance(plan.lock?.grade ?? null);
    const candidates: Array<{ setup: DrawSetup; weight: number; holder: Holder | null }> = [];
    if (layoutHeld) {
      candidates.push({ setup: holderSetup(shape, null, fixed), weight: 1, holder: null });
    } else {
      candidates.push({
        setup: holderSetup(shape, null),
        weight: FREE_LAYOUT_CHANCE,
        holder: null,
      });
      const avoid = new Set([shape.lockTag]);
      for (const holder of pickHolders(pool, shape, avoid)) {
        if (shape.lockNegative && holder.route === "holdNegative") continue;
        candidates.push({ setup: holderSetup(shape, holder), weight: 1, holder });
      }
    }
    let bestOption: { stages: ScenarioStage[]; run: Running; kuva: number } | null = null;
    for (const c of candidates) {
      const branch: Running = { cycles: run.cycles.slice() };
      const own: ScenarioStage[] = [];
      const pre = c.holder ? layoutStage(branch, plan) : null;
      if (pre) own.push(pre);
      const chance =
        c.weight * lockChance(pool, c.setup, shape.lockTag, shape.lockNegative) * grade;
      // The spliced card's other traits are fresh draws: it may already show the lock.
      const cost = layoutHeld
        ? runPartialStage(branch, chance, 1 - Math.min(1, chance), false)
        : runStage(branch, chance, c.holder !== null);
      if (!Number.isFinite(cost.kuva)) continue;
      own.push({
        kind: "lock",
        route: c.holder ? c.holder.route : "free",
        holder: c.holder?.tag ?? null,
        holderNegative: c.holder?.route === "holdNegative",
        chance,
        ...cost,
        locked: c.holder !== null,
      });
      const kuva = own.reduce((s, x) => s + x.kuva, 0);
      if (!bestOption || kuva < bestOption.kuva) bestOption = { stages: own, run: branch, kuva };
    }
    if (!bestOption) return "impossible";
    stages.push(...bestOption.stages);
    run = bestOption.run;
  }

  const finalSetup: DrawSetup = {
    positives: shape.positives,
    negative: shape.negative,
    fixed: [...fixed, ...(shape.lockTag && !shape.lockNegative ? [shape.lockTag] : [])],
    heldNegative: shape.lockTag && shape.lockNegative ? shape.lockTag : null,
  };
  const held = layoutHeld || shape.lockTag !== null;
  let finalRoute: StageRoute = "free";
  if (shape.lockVintage) finalRoute = "vintage";
  else if (shape.lockTag) finalRoute = shape.lockNegative ? "holdNegative" : "holdPositive";
  else if (held) finalRoute = "spliceHeld";
  const chance = finalChance(pool, plan, finalSetup, held ? 1 : FREE_LAYOUT_CHANCE);
  // After a splice or a lock the card holds fresh draws, which may already fit.
  const settled = stages.some((x) => x.kind === "splice" || x.kind === "lock");
  const cost = settled
    ? chance > 0
      ? runPartialStage(run, chance, 1 - Math.min(1, chance), shape.lockTag !== null)
      : { rolls: Infinity, kuva: Infinity }
    : runStage(run, chance, shape.lockTag !== null);
  stages.push({
    kind: "final",
    route: finalRoute,
    holder: shape.lockTag,
    holderNegative: shape.lockNegative,
    chance,
    ...cost,
    locked: shape.lockTag !== null,
  });
  return {
    stages,
    rolls: stages.reduce((s, x) => s + x.rolls, 0),
    kuva: stages.reduce((s, x) => s + x.kuva, 0),
    finalChance: chance,
  };
}

function span(values: number[]): Interval {
  return { min: Math.min(...values), max: Math.max(...values) };
}

/** Cycles for a `confidence` chance of at least one success. */
export function attemptsFor(chance: number, confidence: number): number {
  if (!(chance > 0)) return Infinity;
  if (chance >= 1) return 1;
  return Math.ceil(Math.log1p(-confidence) / Math.log1p(-chance));
}

function traitIndex(weapon: PlannerWeapon): Map<string, PlannerTrait> {
  return new Map(weapon.traits.map((t) => [t.tag, t]));
}

/** Validates a plan against the weapon and reduces it to what the math needs. */
function shapeOf(plan: RivenPlan, weapon: PlannerWeapon): PlanShape | PlanProblem {
  const { positives, negative } = layoutShape(plan.layout);
  const spliceTags = new Set(weapon.splices.map((s) => s.tag));
  const traits = traitIndex(weapon);
  if (plan.positives.length !== positives) return "slotEmpty";
  const splices = plan.positives.flat().filter((t) => spliceTags.has(t));
  if (new Set(splices).size > 1) return "twoSplices";
  const splice = splices[0] ?? null;
  if (splice && plan.positives.some((slot) => slot.includes(splice) && slot.length > 1)) {
    return "twoSplices";
  }
  let lockTag: string | null = null;
  let lockNegative = false;
  if (plan.lock) {
    const slot = plan.lock.slot === 3 ? plan.negatives : plan.positives[plan.lock.slot];
    if (!slot || slot.length !== 1) return "lockNotSingle";
    if (plan.lock.slot === 3 && !negative) return "lockNotSingle";
    lockTag = slot[0];
    lockNegative = plan.lock.slot === 3;
    if (spliceTags.has(lockTag)) return "lockOnSplice";
  }
  const lockVintage = Boolean(lockTag && traits.get(lockTag)?.vintage);
  for (const slot of plan.positives) {
    for (const tag of slot) {
      const trait = traits.get(tag);
      if (trait?.vintage && trait.positive === "excluded" && tag !== lockTag)
        return "vintageNeedsLock";
    }
  }
  for (const tag of negative ? plan.negatives : []) {
    const trait = traits.get(tag);
    if (trait?.vintage && trait.negative === "excluded" && tag !== lockTag)
      return "vintageNeedsLock";
  }
  return { positives, negative, splice, lockTag, lockNegative, lockVintage };
}

/** Adds a vintage lock to every pool, where only the lock can keep it. */
function withVintage(pool: Pool, shape: PlanShape): Pool {
  if (!shape.lockVintage || !shape.lockTag) return pool;
  const pos = new Set(pool.pos);
  const neg = new Set(pool.neg);
  (shape.lockNegative ? neg : pos).add(shape.lockTag);
  return { pos, neg };
}

const EMPTY: Interval = { min: 0, max: 0 };
const NEVER: Interval = { min: Infinity, max: Infinity };

function failed(problem: PlanProblem, uncertain: boolean): PlanResult {
  return {
    ok: false,
    problem,
    stages: [],
    rolls: NEVER,
    kuva: NEVER,
    finalChance: EMPTY,
    attempts50: NEVER,
    attempts90: NEVER,
    uncertain,
  };
}

export function evaluatePlan(weapon: PlannerWeapon, plan: RivenPlan): PlanResult {
  const pools = enumeratePools(weapon);
  const uncertain = pools.length > 1;
  const shape = shapeOf(plan, weapon);
  if (typeof shape === "string") return failed(shape, uncertain);
  if (shape.negative && pools.every((p) => p.neg.size === 0))
    return failed("noNegatives", uncertain);
  if (shape.splice && !weapon.splices.some((s) => s.tag === shape.splice)) {
    return failed("spliceUnavailable", uncertain);
  }

  const runs: Plan2[] = [];
  for (const base of pools) {
    const pool = withVintage(base, shape);
    const result = scenario(pool, plan, shape, weapon);
    if (typeof result === "string") return failed(result, uncertain);
    if (!Number.isFinite(result.kuva)) return failed("impossible", uncertain);
    runs.push(result);
  }

  const first = runs[0];
  const stages: StageResult[] = first.stages.map((stage, i) => {
    const same = runs.map((r) => r.stages[i]).filter((s) => s && s.kind === stage.kind);
    return {
      kind: stage.kind,
      route: stage.route,
      holder: stage.holder,
      holderNegative: stage.holderNegative,
      locked: stage.locked,
      chance: span(same.map((s) => s.chance)),
      rolls: span(same.map((s) => s.rolls)),
      kuva: span(same.map((s) => s.kuva)),
    };
  });
  const finals = runs.map((r) => r.finalChance);
  return {
    ok: true,
    problem: null,
    stages,
    rolls: span(runs.map((r) => r.rolls)),
    kuva: span(runs.map((r) => r.kuva)),
    finalChance: span(finals),
    attempts50: span(finals.map((c) => attemptsFor(c, 0.5))),
    attempts90: span(finals.map((c) => attemptsFor(c, 0.9))),
    uncertain,
  };
}

/** One trait read off a card, by tag, with its grade when known. */
export interface ReadTrait {
  tag: string;
  grade: string | null;
}

interface ReadRoll {
  positives: ReadTrait[];
  negative: ReadTrait | null;
}

export interface RollProgress {
  /** The card is the whole target. */
  target: boolean;
  /** The card has the target's number of positives and negative. */
  layoutOk: boolean;
  /** Target slots the card fills (any order), out of `slots`. */
  matched: number;
  slots: number;
  /** The card traits filling those slots. */
  matchedTags: string[];
  /** The trait the plan locks, whether or not the card has it. */
  lockTag: string | null;
  /** The ingredient pair on the card, when `spliceReady`. */
  spliceTags: [string, string] | null;
  /** The lock's trait sits on the card at its grade, in the target layout. */
  lockReady: boolean;
  /** Two ingredients of the planned splice sit together, one at the grade. */
  spliceReady: boolean;
}

/** The card positives filling the most target slots, each positive in one slot. */
function slotsFilled(tags: readonly string[], slots: readonly (readonly string[])[]): string[] {
  const owner = new Array<number>(slots.length).fill(-1);
  const accepts = (s: number, tag: string): boolean =>
    slots[s].length === 0 || slots[s].includes(tag);
  const claim = (i: number, seen: boolean[]): boolean => {
    for (let s = 0; s < slots.length; s++) {
      if (seen[s] || !accepts(s, tags[i])) continue;
      seen[s] = true;
      if (owner[s] < 0 || claim(owner[s], seen)) {
        owner[s] = i;
        return true;
      }
    }
    return false;
  };
  for (let i = 0; i < tags.length; i++) claim(i, new Array<boolean>(slots.length).fill(false));
  return owner.filter((i) => i >= 0).map((i) => tags[i]);
}

/** Can each card positive take a distinct slot that accepts it? */
function fillsSlots(tags: readonly string[], slots: readonly (readonly string[])[]): boolean {
  if (tags.length !== slots.length) return false;
  const used = new Array<boolean>(slots.length).fill(false);
  const place = (i: number): boolean => {
    if (i === tags.length) return true;
    for (let s = 0; s < slots.length; s++) {
      if (used[s] || (slots[s].length > 0 && !slots[s].includes(tags[i]))) continue;
      used[s] = true;
      if (place(i + 1)) return true;
      used[s] = false;
    }
    return false;
  };
  return place(0);
}

export function rollProgress(weapon: PlannerWeapon, plan: RivenPlan, roll: ReadRoll): RollProgress {
  const shape = shapeOf(plan, weapon);
  const none: RollProgress = {
    target: false,
    layoutOk: false,
    matched: 0,
    slots: 0,
    matchedTags: [],
    lockTag: null,
    spliceTags: null,
    lockReady: false,
    spliceReady: false,
  };
  if (typeof shape === "string") return none;
  const inLayout =
    roll.positives.length === shape.positives && Boolean(roll.negative) === shape.negative;
  const grades = new Map<string, string | null>();
  for (const t of roll.positives) grades.set(t.tag, t.grade);
  const tags = roll.positives.map((t) => t.tag);
  const negativeFits = Boolean(
    shape.negative &&
    roll.negative &&
    (plan.negatives.length === 0 || plan.negatives.includes(roll.negative.tag)),
  );
  const matchedTags = slotsFilled(tags, plan.positives);
  if (negativeFits && roll.negative) matchedTags.push(roll.negative.tag);
  const slots = shape.positives + (shape.negative ? 1 : 0);

  let lockReady = false;
  if (shape.lockTag && inLayout) {
    const hit = shape.lockNegative
      ? roll.negative?.tag === shape.lockTag
        ? roll.negative.grade
        : undefined
      : grades.has(shape.lockTag)
        ? grades.get(shape.lockTag)
        : undefined;
    lockReady = hit !== undefined && gradeAtLeast(hit, plan.lock?.grade ?? null);
  }

  let spliceTags: [string, string] | null = null;
  const splice = shape.splice ? weapon.splices.find((s) => s.tag === shape.splice) : null;
  if (splice && inLayout && !tags.includes(splice.tag)) {
    const on = new Map<string, string | null>(grades);
    // A splice keeps the stronger roll: a harsh negative is a good ingredient.
    if (roll.negative) on.set(roll.negative.tag, mirrorGrade(roll.negative.grade));
    const pair = splice.recipes.find(
      ([a, b]) =>
        on.has(a) &&
        on.has(b) &&
        (gradeAtLeast(on.get(a), plan.spliceGrade) || gradeAtLeast(on.get(b), plan.spliceGrade)),
    );
    spliceTags = pair ? [pair[0], pair[1]] : null;
  }
  const spliceReady = spliceTags !== null;

  let target = inLayout && fillsSlots(tags, plan.positives);
  if (target && shape.negative && plan.negatives.length > 0) {
    target = Boolean(roll.negative && plan.negatives.includes(roll.negative.tag));
  }
  if (target && shape.splice) target = gradeAtLeast(grades.get(shape.splice), plan.spliceGrade);
  if (target && shape.lockTag && plan.lock?.grade) {
    const g = shape.lockNegative ? roll.negative?.grade : grades.get(shape.lockTag);
    target = gradeAtLeast(g, plan.lock.grade);
  }
  return {
    target,
    layoutOk: inLayout,
    matched: matchedTags.length,
    slots,
    matchedTags,
    lockTag: shape.lockTag,
    spliceTags,
    lockReady,
    spliceReady,
  };
}

/** What the player hunts next. `then` marks a goal that starts once they act on
 *  this card (lock its trait, splice its pair); otherwise it is still the hunt.
 *  `lockHeld`: the lock already sits on the card the player rolled from. */
export function nextGoal(
  weapon: PlannerWeapon,
  plan: RivenPlan,
  result: PlanResult,
  roll: ReadRoll,
  progress: RollProgress,
  lockHeld = false,
): { stage: StageResult; then: boolean } | null {
  const shape = shapeOf(plan, weapon);
  if (typeof shape === "string" || !result.ok || progress.target) return null;
  const stage = (kind: StageKind): StageResult | null =>
    result.stages.find((s) => s.kind === kind) ?? null;
  const hunt = (kind: StageKind) => {
    const found = (!progress.layoutOk && stage("layout")) || stage(kind);
    return found ? { stage: found, then: false } : null;
  };
  const after = (kind: StageKind) => {
    const found = stage(kind) ?? stage("final");
    return found ? { stage: found, then: true } : null;
  };
  const lockPending = Boolean(shape.lockTag && !shape.lockVintage && !lockHeld);
  if (shape.splice && !roll.positives.some((t) => t.tag === shape.splice)) {
    return progress.spliceReady ? after(lockPending ? "lock" : "final") : hunt("splice");
  }
  // A locked trait sits on every later card, so a card without it at its grade is still hunting.
  if (lockPending && !progress.lockReady) return hunt("lock");
  return lockPending ? after("final") : hunt("final");
}
