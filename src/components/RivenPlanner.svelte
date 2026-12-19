<script lang="ts">
  import { onMount } from "svelte";
  import { confirmWithDialog, invoke } from "../lib/ipc.js";
  import { locale, tr, type MessageKey } from "../lib/i18n.js";
  import { readStorage, writeStorage } from "../lib/persistence.js";
  import ThemedInput from "./ThemedInput.svelte";
  import ThemedPanel from "./ThemedPanel.svelte";
  import SegmentedControl from "./SegmentedControl.svelte";
  import { PLAN_ICONS } from "../../renderer/riven-plan-icons.js";
  import {
    RIVEN_GRADES,
    RIVEN_LAYOUTS,
    evaluatePlan,
    isRivenGrade,
    layoutShape,
    type Interval,
    type PlanProblem,
    type PlannerTrait,
    type PlannerWeapon,
    type PoolState,
    type RivenLayout,
    type RivenPlan,
    type StageResult,
  } from "../../config/shared/rivenOdds.js";
  import {
    applyOverrides,
    defaultRivenPlan,
    type PoolOverrides,
    type RivenPlannerState,
  } from "../../config/shared/rivenPlanState.js";

  const LAST_WEAPON_KEY = "wf_riven_planner_weapon";
  const SAVE_DELAY_MS = 300;
  const NEGATIVE_SLOT = 3;
  const SIDES = ["positive", "negative"] as const;
  /** The marks the riven overlay puts on a rolled card, as the legend shows them. */
  const OVERLAY_MARKS = [
    { kind: "wanted", key: "overlay.riven.markWanted", color: "text-accent-bright" },
    { kind: "toLock", key: "overlay.riven.markToLock", color: "text-warning" },
    { kind: "locked", key: "overlay.riven.markLocked", color: "text-success" },
    { kind: "splice", key: "overlay.riven.markSplice", color: "text-accent-bright" },
  ] as const;
  const SELECT_CLASS =
    "h-6 leading-none cursor-pointer rounded-[var(--radius-md)] border border-[color:var(--ui-control-border)] bg-bg-surface px-1.5 py-0 text-xs text-text-primary [&_option]:bg-bg-surface [&_option]:text-text-primary";

  const STAGE_KEYS: Record<string, MessageKey> = {
    "layout:free": "rivens.planner.stage.layout",
    "splice:pairFree": "rivens.planner.stage.splicePairFree",
    "splice:pairHeld": "rivens.planner.stage.splicePairHeld",
    "splice:ingredientFree": "rivens.planner.stage.spliceIngredientFree",
    "splice:ingredientHeld": "rivens.planner.stage.spliceIngredientHeld",
    "splice:vintage": "rivens.planner.stage.spliceVintage",
    "lock:free": "rivens.planner.stage.lockFree",
    "lock:holdNegative": "rivens.planner.stage.lockHeld",
    "lock:holdPositive": "rivens.planner.stage.lockHeld",
    "final:free": "rivens.planner.stage.finalFree",
    "final:holdNegative": "rivens.planner.stage.finalLocked",
    "final:holdPositive": "rivens.planner.stage.finalLocked",
    "final:spliceHeld": "rivens.planner.stage.finalSplice",
    "final:vintage": "rivens.planner.stage.finalVintage",
  };

  let weaponNames: string[] = $state([]);
  let weaponSearch = $state("");
  let showWeaponDropdown = $state(false);
  let weapon = $state<PlannerWeapon | null>(null);
  let plan = $state<RivenPlan>(defaultRivenPlan());
  let overrides = $state<PoolOverrides>({});
  let plannerState = $state<RivenPlannerState | null>(null);
  let showPool = $state(false);
  let weaponRequest = 0;
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let loadedWeapon = "";

  const filteredWeapons = $derived.by(() => {
    const q = weaponSearch.trim().toLowerCase();
    const list = q ? weaponNames.filter((n) => n.toLowerCase().includes(q)) : weaponNames;
    return list.slice(0, 50);
  });

  const effective = $derived(weapon ? applyOverrides(weapon, overrides) : null);
  const result = $derived(effective ? evaluatePlan(effective, $state.snapshot(plan)) : null);
  const shape = $derived(layoutShape(plan.layout));
  const traitByTag = $derived(new Map((effective?.traits ?? []).map((t) => [t.tag, t])));
  const spliceTags = $derived(new Set((effective?.splices ?? []).map((s) => s.tag)));
  const usedSplice = $derived(plan.positives.flat().find((t) => spliceTags.has(t)) ?? null);
  const following = $derived(plannerState?.follow !== false);

  /** A lock change worth a fifth of the Kuva or more, to offer with one click. */
  const suggestion = $derived.by(() => {
    if (!effective || !result?.ok) return null;
    const base = $state.snapshot(plan);
    const options: Array<RivenPlan["lock"]> = [];
    if (base.lock) options.push(null);
    for (const slot of [...base.positives.keys(), ...(shape.negative ? [NEGATIVE_SLOT] : [])]) {
      if (slot !== base.lock?.slot && canLock(slot)) {
        options.push({ slot, grade: base.lock?.grade ?? null });
      }
    }
    let best: { lock: RivenPlan["lock"]; result: NonNullable<typeof result> } | null = null;
    for (const lock of options) {
      const other = evaluatePlan(effective, { ...base, lock });
      if (other.ok && (!best || other.kuva.max < best.result.kuva.max))
        best = { lock, result: other };
    }
    return best && best.result.kuva.max < result.kuva.max * 0.8 ? best : null;
  });

  const LAYOUT_OPTIONS = $derived(
    RIVEN_LAYOUTS.map((value) => ({ value, label: layoutLabel(value) })),
  );

  function layoutLabel(layout: RivenLayout): string {
    const { positives, negative } = layoutShape(layout);
    return negative
      ? $tr("rivens.planner.layoutWithNegative", { count: positives })
      : $tr("rivens.planner.layoutNoNegative", { count: positives });
  }

  function nameOf(tag: string | null): string {
    if (!tag) return "";
    const trait = traitByTag.get(tag);
    if (trait) return trait.name;
    return effective?.splices.find((s) => s.tag === tag)?.name ?? tag;
  }

  function stateMark(trait: PlannerTrait, side: "positive" | "negative"): string {
    if (trait[side] === "unresolved") return " (?)";
    if (trait[side] === "excluded" && trait.vintage) return ` (${$tr("rivens.planner.vintage")})`;
    return "";
  }

  function positiveOptions(slot: number): Array<{ tag: string; label: string }> {
    if (!effective) return [];
    const taken = new Set(plan.positives.flatMap((s, i) => (i === slot ? [] : s)));
    const current = new Set(plan.positives[slot]);
    const out: Array<{ tag: string; label: string }> = [];
    for (const trait of effective.traits) {
      if (current.has(trait.tag)) continue;
      if (trait.positive === "excluded" && !trait.vintage) continue;
      out.push({ tag: trait.tag, label: trait.name + stateMark(trait, "positive") });
    }
    if (current.size === 0) {
      for (const splice of effective.splices) {
        if (usedSplice && usedSplice !== splice.tag) continue;
        if (taken.has(splice.tag)) continue;
        out.push({ tag: splice.tag, label: `${splice.name} (${$tr("rivens.planner.splice")})` });
      }
    }
    return out;
  }

  function negativeOptions(): Array<{ tag: string; label: string }> {
    if (!effective) return [];
    const current = new Set(plan.negatives);
    return effective.traits
      .filter((t) => !current.has(t.tag) && (t.negative !== "excluded" || t.vintage))
      .map((t) => ({ tag: t.tag, label: t.name + stateMark(t, "negative") }));
  }

  function slotTags(slot: number): string[] {
    return slot === NEGATIVE_SLOT ? plan.negatives : plan.positives[slot];
  }

  function addTag(slot: number, tag: string): void {
    if (!tag) return;
    if (slot === NEGATIVE_SLOT) {
      plan.negatives = [...plan.negatives, tag];
    } else if (spliceTags.has(tag)) {
      plan.positives[slot] = [tag];
    } else {
      plan.positives[slot] = [...plan.positives[slot], tag];
    }
    keepLockValid();
  }

  function removeTag(slot: number, tag: string): void {
    if (slot === NEGATIVE_SLOT) plan.negatives = plan.negatives.filter((t) => t !== tag);
    else plan.positives[slot] = plan.positives[slot].filter((t) => t !== tag);
    keepLockValid();
  }

  function canLock(slot: number): boolean {
    const tags = slotTags(slot);
    return tags.length === 1 && !spliceTags.has(tags[0]);
  }

  function keepLockValid(): void {
    if (plan.lock && !canLock(plan.lock.slot)) plan.lock = null;
  }

  function toggleLock(slot: number): void {
    if (plan.lock?.slot === slot) plan.lock = null;
    else if (canLock(slot)) plan.lock = { slot, grade: plan.lock?.grade ?? null };
  }

  function setLayout(layout: RivenLayout): void {
    const { positives, negative } = layoutShape(layout);
    const slots = Array.from({ length: positives }, (_, i) => plan.positives[i] ?? []);
    plan.layout = layout;
    plan.positives = slots;
    if (!negative) plan.negatives = [];
    if (plan.lock && (plan.lock.slot === NEGATIVE_SLOT ? !negative : plan.lock.slot >= positives)) {
      plan.lock = null;
    }
  }

  function gradeValue(value: string): (typeof RIVEN_GRADES)[number] | null {
    return isRivenGrade(value) ? value : null;
  }

  function overrideState(tag: string, side: "positive" | "negative"): PoolState | undefined {
    return overrides[tag]?.[side];
  }

  /** Cycles a pool correction: as the export says, then rollable, then not. */
  function cycleOverride(tag: string, side: "positive" | "negative"): void {
    const order: Array<PoolState | undefined> = [undefined, "allowed", "excluded"];
    const next = order[(order.indexOf(overrideState(tag, side)) + 1) % order.length];
    const fix = { ...(overrides[tag] ?? {}) };
    if (next) fix[side] = next;
    else delete fix[side];
    const copy = { ...overrides };
    if (fix.positive || fix.negative) copy[tag] = fix;
    else delete copy[tag];
    overrides = copy;
  }

  function stateKey(state: PoolState): MessageKey {
    if (state === "allowed") return "rivens.planner.poolAllowed";
    if (state === "excluded") return "rivens.planner.poolExcluded";
    return "rivens.planner.poolUnresolved";
  }

  function stateClass(state: PoolState): string {
    if (state === "allowed") return "text-success";
    if (state === "excluded") return "text-text-muted line-through";
    return "text-warning";
  }

  async function selectWeapon(name: string): Promise<void> {
    const token = ++weaponRequest;
    weaponSearch = name;
    showWeaponDropdown = false;
    const built = await invoke("getRivenPlannerWeapon", name);
    if (token !== weaponRequest || !built) return;
    const saved = plannerState?.entries[name];
    loadedWeapon = "";
    weapon = built;
    plan = saved ? saved.plan : defaultRivenPlan();
    overrides = saved ? saved.overrides : {};
    loadedWeapon = name;
    writeStorage(LAST_WEAPON_KEY, name);
  }

  function scheduleSave(): void {
    if (!weapon || loadedWeapon !== weapon.name) return;
    const entry = {
      weapon: weapon.name,
      plan: $state.snapshot(plan),
      overrides: $state.snapshot(overrides),
    };
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void invoke("saveRivenPlan", entry).then((next) => (plannerState = next));
    }, SAVE_DELAY_MS);
  }

  $effect(() => {
    // Reading both deeply ties the save to every edit.
    JSON.stringify(plan);
    JSON.stringify(overrides);
    scheduleSave();
  });

  /** Forgets this weapon's plan; the overlay stops checking rolls when it was the followed one. */
  async function deletePlan(): Promise<void> {
    if (!weapon) return;
    const name = weapon.name;
    const ok = await confirmWithDialog($tr("rivens.planner.deleteConfirm", { weapon: name }), $tr);
    if (!ok) return;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    // Cleared before the plan resets, so the reset is not saved straight back.
    weaponRequest += 1;
    loadedWeapon = "";
    weapon = null;
    weaponSearch = "";
    plan = defaultRivenPlan();
    overrides = {};
    writeStorage(LAST_WEAPON_KEY, "");
    plannerState = await invoke("deleteRivenPlan", name);
  }

  async function setFollowing(on: boolean): Promise<void> {
    plannerState = await invoke("setRivenPlanFollow", on);
  }

  async function setDing(on: boolean): Promise<void> {
    plannerState = await invoke("setRivenPlanFollow", undefined, on);
  }

  onMount(async () => {
    const [names, state] = await Promise.all([
      invoke("getRivenPlannerWeapons"),
      invoke("getRivenPlannerState"),
    ]);
    weaponNames = names;
    plannerState = state;
    const start = state.active ?? readStorage(LAST_WEAPON_KEY);
    if (start && names.includes(start)) await selectWeapon(start);
  });

  function number(value: number, digits = 0): string {
    return value.toLocaleString($locale, { maximumFractionDigits: digits });
  }

  function span(value: Interval, show: (n: number) => string): string {
    if (!Number.isFinite(value.max)) return "∞";
    const low = show(value.min);
    const high = show(value.max);
    return low === high ? low : `${low} – ${high}`;
  }

  function rolls(n: number): string {
    return number(n, n < 10 ? 1 : 0);
  }

  function kuva(n: number): string {
    return number(Math.round(n / 100) * 100);
  }

  /** "N" of "1 in N" for a chance per cycle. */
  function oneIn(p: number): string {
    if (!(p > 0)) return "\u221E";
    const n = 1 / p;
    return number(n, n < 10 ? 1 : 0);
  }

  /** "1 in N" across an interval of chances: the likelier end is the smaller N. */
  function oddsSpan(chance: Interval): string {
    return span({ min: 1 / chance.max, max: 1 / chance.min }, (n) => oneIn(1 / n));
  }

  function percent(p: number): string {
    const pct = p * 100;
    if (pct >= 10) return `${number(pct, 1)}%`;
    if (pct >= 0.1) return `${number(pct, 2)}%`;
    return `${number(pct, 4)}%`;
  }

  function stageText(stage: StageResult): string {
    // Any trait of that side keeps the layout; only a vintage lock is a specific stat.
    let holder = nameOf(stage.holder);
    if (stage.route !== "vintage" && stage.kind !== "final") {
      holder = stage.holderNegative
        ? $tr("rivens.planner.holderNegative")
        : $tr("rivens.planner.holderPositive");
    }
    const lockTag = plan.lock ? slotTags(plan.lock.slot)[0] : null;
    const params = {
      holder,
      stat: nameOf(lockTag),
      grade: gradeText(plan.lock?.grade ?? null),
      spliceGrade: gradeText(plan.spliceGrade),
      splice: nameOf(usedSplice),
      layout: layoutLabel(plan.layout),
    };
    return $tr(
      STAGE_KEYS[`${stage.kind}:${stage.route}`] ?? "rivens.planner.stage.finalFree",
      params,
    );
  }

  function gradeText(grade: string | null): string {
    return grade ? $tr("rivens.planner.gradeOrBetter", { grade }) : $tr("rivens.planner.anyGrade");
  }

  function problemKey(problem: PlanProblem): MessageKey {
    return `rivens.planner.problem.${problem}` as MessageKey;
  }
</script>

<div
  class="grid grid-cols-[minmax(260px,340px)_1fr] gap-4 max-[900px]:grid-cols-1"
  data-riven-planner
>
  <div class="flex flex-col gap-3">
    <div class="flex flex-col gap-1.5">
      <span class="font-display text-xs uppercase tracking-[0.06em] text-text-muted"
        >{$tr("rivens.finder.weapon")}</span
      >
      <div class="relative">
        <ThemedInput
          type="text"
          placeholder={$tr("rivens.finder.weaponPlaceholder")}
          bind:value={weaponSearch}
          onFocus={() => (showWeaponDropdown = true)}
          onInput={() => (showWeaponDropdown = true)}
          className="w-full"
        />
        {#if showWeaponDropdown && filteredWeapons.length > 0 && weaponSearch !== weapon?.name}
          <div
            class="absolute top-full left-0 right-0 max-h-[220px] overflow-y-auto bg-bg-raised border border-border-strong rounded-b-[0.375rem] z-50"
          >
            {#each filteredWeapons as name (name)}
              <button
                class="block w-full py-1.5 px-2.5 border-0 bg-transparent text-text-primary font-body text-sm text-left cursor-pointer hover:bg-bg-hover hover:text-accent"
                onclick={() => void selectWeapon(name)}>{name}</button
              >
            {/each}
          </div>
        {/if}
      </div>
      {#if weapon && plannerState?.entries[weapon.name]}
        <button
          class="self-end border-0 bg-transparent p-0 text-xs text-text-muted cursor-pointer hover:text-danger"
          data-riven-planner-delete
          onclick={() => void deletePlan()}>{$tr("rivens.planner.deletePlan")}</button
        >
      {/if}
    </div>

    {#if weapon}
      <div class="flex flex-col gap-1.5">
        <span class="font-display text-xs uppercase tracking-[0.06em] text-text-muted"
          >{$tr("rivens.planner.layout")}</span
        >
        <SegmentedControl
          value={plan.layout}
          options={LAYOUT_OPTIONS}
          onChange={(value) => setLayout(value)}
          wrap
        />
      </div>

      <div class="flex flex-col gap-1.5" data-riven-planner-slots>
        <span class="font-display text-xs uppercase tracking-[0.06em] text-text-muted"
          >{$tr("rivens.planner.target")}</span
        >
        {#each [...plan.positives.keys(), ...(shape.negative ? [NEGATIVE_SLOT] : [])] as slot (slot)}
          {@const negative = slot === NEGATIVE_SLOT}
          {@const tags = slotTags(slot)}
          {@const options = negative ? negativeOptions() : positiveOptions(slot)}
          <div
            data-riven-planner-slot={slot}
            class="flex flex-col gap-1 py-1.5 px-2 rounded-md border {negative
              ? 'bg-danger-bg border-danger-dim'
              : 'bg-success-bg border-success-dim'}"
          >
            <div class="flex items-center gap-1.5">
              <span
                class="font-display text-sm font-bold w-4 text-center shrink-0 {negative
                  ? 'text-danger'
                  : 'text-success'}">{negative ? "−" : "+"}</span
              >
              <div class="flex flex-wrap gap-1 flex-1 min-w-0">
                {#if tags.length === 0}
                  <span class="text-xs text-text-muted"
                    >{negative
                      ? $tr("rivens.finder.anyNegative")
                      : $tr("rivens.finder.anyPositive")}</span
                  >
                {/if}
                {#each tags as tag (tag)}
                  <button
                    class="py-0.5 px-1.5 rounded border border-border bg-bg-raised text-xs text-text-primary cursor-pointer hover:border-danger"
                    title={$tr("rivens.planner.removeStat")}
                    onclick={() => removeTag(slot, tag)}>{nameOf(tag)} ×</button
                  >
                {/each}
              </div>
              <button
                class="py-0.5 px-1.5 rounded border text-xs cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 {plan
                  .lock?.slot === slot
                  ? 'border-accent text-accent'
                  : 'border-border text-text-muted'}"
                disabled={!canLock(slot)}
                aria-pressed={plan.lock?.slot === slot}
                title={$tr("rivens.planner.lockHint")}
                onclick={() => toggleLock(slot)}>{$tr("rivens.planner.lock")}</button
              >
            </div>
            {#if !(tags.length === 1 && spliceTags.has(tags[0]))}
              <select
                class="{SELECT_CLASS} w-full"
                value=""
                aria-label={$tr("rivens.planner.addStat")}
                onchange={(e) => {
                  addTag(slot, e.currentTarget.value);
                  e.currentTarget.value = "";
                }}
              >
                <option value="">{$tr("rivens.planner.addStat")}</option>
                {#each options as option (option.tag)}
                  <option value={option.tag}>{option.label}</option>
                {/each}
              </select>
            {/if}
          </div>
        {/each}
      </div>

      <div class="flex flex-col gap-1.5">
        {#if plan.lock}
          <label class="flex items-center gap-1.5 text-xs text-text-secondary">
            <span class="min-w-28">{$tr("rivens.planner.lockGrade")}</span>
            <select
              class={SELECT_CLASS}
              value={plan.lock.grade ?? ""}
              onchange={(e) => {
                if (plan.lock)
                  plan.lock = { ...plan.lock, grade: gradeValue(e.currentTarget.value) };
              }}
            >
              <option value="">{$tr("rivens.planner.anyGrade")}</option>
              {#each RIVEN_GRADES as grade (grade)}
                <option value={grade}>{$tr("rivens.planner.gradeOrBetter", { grade })}</option>
              {/each}
            </select>
          </label>
        {/if}
        {#if usedSplice}
          <label class="flex items-center gap-1.5 text-xs text-text-secondary">
            <span class="min-w-28">{$tr("rivens.planner.spliceGrade")}</span>
            <select
              class={SELECT_CLASS}
              value={plan.spliceGrade ?? ""}
              onchange={(e) => (plan.spliceGrade = gradeValue(e.currentTarget.value))}
            >
              <option value="">{$tr("rivens.planner.anyGrade")}</option>
              {#each RIVEN_GRADES as grade (grade)}
                <option value={grade}>{$tr("rivens.planner.gradeOrBetter", { grade })}</option>
              {/each}
            </select>
          </label>
        {/if}
        <label class="flex items-center gap-1.5 text-xs text-text-secondary">
          <span class="min-w-28">{$tr("rivens.planner.cycles")}</span>
          <input
            type="number"
            class="{SELECT_CLASS} w-20"
            min="0"
            max="999"
            value={plan.cycles}
            onchange={(e) => {
              const n = Number(e.currentTarget.value);
              plan.cycles = Number.isFinite(n) ? Math.max(0, Math.min(999, Math.floor(n))) : 0;
            }}
          />
        </label>
        <label
          class="flex items-center gap-1.5 text-xs text-text-secondary cursor-pointer select-none"
        >
          <input type="checkbox" bind:checked={plan.hasLayout} />
          <span>{$tr("rivens.planner.hasLayout")}</span>
        </label>
      </div>

      <div class="flex flex-col gap-1.5 pt-2 border-t border-border">
        <label
          class="flex items-center gap-1.5 text-xs text-text-secondary cursor-pointer select-none"
        >
          <input
            type="checkbox"
            data-riven-planner-follow
            checked={following}
            onchange={(e) => void setFollowing(e.currentTarget.checked)}
          />
          <span>{$tr("rivens.planner.follow")}</span>
        </label>
        <label
          class="flex items-center gap-1.5 text-xs text-text-secondary cursor-pointer select-none"
        >
          <input
            type="checkbox"
            checked={plannerState?.ding !== false}
            onchange={(e) => void setDing(e.currentTarget.checked)}
          />
          <span>{$tr("rivens.planner.ding")}</span>
        </label>
        <div
          class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-muted"
          data-riven-planner-legend
        >
          <span>{$tr("rivens.planner.legend")}</span>
          {#each OVERLAY_MARKS as mark (mark.kind)}
            <span class="inline-flex items-center gap-1">
              <svg class="w-3 h-3 {mark.color}" viewBox="0 0 16 16" aria-hidden="true">
                {#each PLAN_ICONS[mark.kind] as part, index (index)}
                  <path
                    d={part.d}
                    fill={part.fill ? "currentColor" : "none"}
                    stroke={part.fill ? "none" : "currentColor"}
                    stroke-width="1.6"
                    stroke-linecap="round"
                  />
                {/each}
              </svg>
              {$tr(mark.key)}
            </span>
          {/each}
        </div>
      </div>
    {/if}
  </div>

  <div class="flex flex-col gap-3 min-w-0">
    {#if !weapon}
      <div class="text-sm text-text-muted py-6">{$tr("rivens.planner.pickWeapon")}</div>
    {:else if result && !result.ok && result.problem}
      <ThemedPanel className="px-3 py-2 text-sm text-warning">
        <span data-riven-planner-problem={result.problem}>{$tr(problemKey(result.problem))}</span>
      </ThemedPanel>
    {:else if result}
      <ThemedPanel className="flex flex-col gap-2 px-3 py-2.5">
        <div class="flex flex-wrap items-baseline gap-x-6 gap-y-1" data-riven-planner-totals>
          <span class="font-display text-sm text-text-secondary"
            >{$tr("rivens.planner.totalRolls")}
            <strong class="text-text-primary">{span(result.rolls, rolls)}</strong></span
          >
          <span class="font-display text-sm text-text-secondary"
            >{$tr("rivens.planner.totalKuva")}
            <strong class="text-accent-bright">{span(result.kuva, kuva)}</strong></span
          >
        </div>
        <div class="text-sm text-text-primary" data-riven-planner-odds>
          {$tr("rivens.planner.finalChance", {
            odds: oddsSpan(result.finalChance),
            chance: span(result.finalChance, percent),
          })}
        </div>
        <div class="text-xs text-text-muted">
          {$tr("rivens.planner.attempts", {
            half: span(result.attempts50, (n) => number(n)),
            most: span(result.attempts90, (n) => number(n)),
          })}
        </div>
        {#if result.uncertain}
          <div class="text-xs text-warning">{$tr("rivens.planner.uncertain")}</div>
        {/if}
      </ThemedPanel>

      {#if suggestion}
        {@const lockTag = suggestion.lock ? slotTags(suggestion.lock.slot)[0] : null}
        <ThemedPanel
          className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm text-text-primary"
        >
          <span class="flex-1 min-w-0" data-riven-planner-suggestion
            >{$tr(lockTag ? "rivens.planner.suggestLock" : "rivens.planner.suggestNoLock", {
              stat: nameOf(lockTag),
              rolls: span(suggestion.result.rolls, rolls),
              kuva: span(suggestion.result.kuva, kuva),
              rollsNow: span(result.rolls, rolls),
              kuvaNow: span(result.kuva, kuva),
            })}</span
          >
          <button
            class="py-1 px-2.5 rounded border border-accent text-accent text-xs cursor-pointer hover:bg-accent hover:text-bg-base"
            onclick={() => (plan.lock = suggestion?.lock ?? null)}
            >{$tr("rivens.planner.apply")}</button
          >
        </ThemedPanel>
      {/if}

      <ol class="flex flex-col gap-1.5 m-0 p-0 list-none">
        {#each result.stages as stage, index (index)}
          <li data-riven-planner-stage={stage.kind}>
            <ThemedPanel className="flex flex-col gap-0.5 px-3 py-2">
              <div class="flex items-baseline gap-2">
                <span class="font-display text-xs font-bold text-accent-bright">{index + 1}.</span>
                <span class="text-sm text-text-primary">{stageText(stage)}</span>
              </div>
              <div class="flex flex-wrap gap-x-4 text-xs text-text-muted pl-5">
                <span
                  >{$tr("rivens.planner.perRoll", {
                    odds: oddsSpan(stage.chance),
                    chance: span(stage.chance, percent),
                  })}</span
                >
                <span
                  >{$tr("rivens.planner.expectedRolls", { rolls: span(stage.rolls, rolls) })}</span
                >
                <span>{$tr("rivens.planner.expectedKuva", { kuva: span(stage.kuva, kuva) })}</span>
                {#if stage.locked}
                  <span class="text-accent">{$tr("rivens.planner.lockedCost")}</span>
                {/if}
              </div>
            </ThemedPanel>
          </li>
        {/each}
      </ol>
    {/if}

    {#if effective}
      <p class="text-xs text-text-muted m-0">{$tr("rivens.planner.assumptions")}</p>
      <div class="flex flex-col gap-1.5">
        <button
          class="self-start border-0 bg-transparent p-0 font-display text-xs uppercase tracking-[0.06em] text-text-muted cursor-pointer hover:text-accent"
          aria-expanded={showPool}
          onclick={() => (showPool = !showPool)}
          >{showPool ? "▾" : "▸"} {$tr("rivens.planner.pool")}</button
        >
        {#if showPool}
          <p class="text-xs text-text-muted m-0">{$tr("rivens.planner.poolHint")}</p>
          <div
            class="grid grid-cols-[1fr_auto_auto] gap-x-3 gap-y-0.5 text-xs"
            data-riven-planner-pool
          >
            <span></span>
            <span class="text-text-muted">{$tr("rivens.planner.positive")}</span>
            <span class="text-text-muted">{$tr("rivens.planner.negative")}</span>
            {#each effective.traits as trait (trait.tag)}
              <span class="text-text-secondary truncate"
                >{trait.name}{trait.vintage ? ` (${$tr("rivens.planner.vintage")})` : ""}</span
              >
              {#each SIDES as side (side)}
                <button
                  class="border-0 bg-transparent p-0 text-left cursor-pointer {stateClass(
                    trait[side],
                  )} {overrideState(trait.tag, side) ? 'underline decoration-dotted' : ''}"
                  title={$tr("rivens.planner.poolToggle")}
                  onclick={() => cycleOverride(trait.tag, side)}
                  >{$tr(stateKey(trait[side]))}</button
                >
              {/each}
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  </div>
</div>
