<script lang="ts">
  import ItemImage from "../ItemImage.svelte";
  import SearchBox from "../SearchBox.svelte";
  import SegmentedControl from "../SegmentedControl.svelte";
  import PlanPlat from "./PlanPlat.svelte";
  import { locale, tr, type MessageKey } from "../../lib/i18n.js";
  import { goalPrices } from "../../lib/relic/planPrices.js";
  import type { PlanGoalView, PlanPartView, PlanSetOption } from "../../lib/relic/relicPlan.js";
  import { formatPlanChance } from "../../lib/relic/planFormat.js";
  import { wfmItems } from "../../stores/data.js";
  import { priceCacheRevision } from "../../stores/pricing.js";
  import {
    MAX_SETS_PER_GOAL,
    patchRelicPlan,
    relicPlanSettings,
    setPlanGoal,
  } from "../../stores/relicPlan.js";

  interface Props {
    goals: PlanGoalView[];
    options: PlanSetOption[];
    onOpen: (root: string) => void;
  }

  const { goals, options, onOpen }: Props = $props();

  const RESULT_LIMIT = 24;
  const PART_STATE: Record<PlanPartView["state"], { key: MessageKey; cls: string }> = {
    held: { key: "relicPlan.part.held", cls: "border-success/35 text-success" },
    wanted: { key: "relicPlan.part.wanted", cls: "border-accent/50 bg-accent/10 text-accent" },
    none: { key: "relicPlan.part.none", cls: "border-danger/50 bg-danger/10 text-danger" },
  };
  const LEGEND = ["held", "wanted", "none"] as const;

  let adding = $state(false);
  let query = $state("");

  const squads = $derived([
    { value: 1, label: $tr("relics.squad.solo") },
    { value: 2, label: $tr("relics.squad.p2") },
    { value: 3, label: $tr("relics.squad.p3") },
    { value: 4, label: $tr("relics.squad.p4") },
  ]);
  const chosen = $derived(new Set(goals.map((goal) => goal.root)));
  const matches = $derived.by(() => {
    if (!adding && goals.length > 0) return [];
    const words = query.trim().toLowerCase();
    return options.filter(
      ({ root, name, label }) =>
        !chosen.has(root) &&
        (name.toLowerCase().includes(words) || label.toLowerCase().includes(words)),
    );
  });
  const prices = $derived.by(() => {
    void $priceCacheRevision;
    return new Map(goals.map((goal) => [goal.root, goalPrices(goal, $wfmItems)]));
  });

  function add(root: string): void {
    setPlanGoal(root, 1);
    adding = false;
    query = "";
  }

  function lackingNames(goal: PlanGoalView): string {
    return goal.parts
      .filter((part) => part.state === "none")
      .map((part) => part.label)
      .join(", ");
  }
</script>

<section class="grid gap-2.5" aria-label={$tr("relicPlan.goals")} data-relic-plan-goals>
  <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
    <h3 class="m-0 font-display text-lg font-semibold text-text-primary">
      {$tr("relicPlan.goals")}
    </h3>
    {#if goals.length > 0}
      <span class="flex flex-wrap gap-1.5 text-xs">
        {#each LEGEND as state (state)}
          <span class="plan-chip {PART_STATE[state].cls}">{$tr(PART_STATE[state].key)}</span>
        {/each}
      </span>
      <span
        class="ml-auto flex items-center gap-2 text-sm text-text-muted"
        title={$tr("relicPlan.squadHint")}
      >
        {$tr("relics.squadLabel")}
        <SegmentedControl
          value={$relicPlanSettings.squadSize}
          options={squads}
          onChange={(squadSize) => patchRelicPlan({ squadSize })}
        />
      </span>
      <button
        type="button"
        class="btn-secondary btn-sm"
        aria-expanded={adding}
        data-relic-plan-add
        onclick={() => (adding = !adding)}>{$tr("relicPlan.addSet")}</button
      >
    {/if}
  </div>

  {#if adding || goals.length === 0}
    <div
      class="grid gap-2 rounded-[var(--radius-lg)] border border-[var(--ui-panel-border)] bg-[var(--ui-panel-bg)] p-3"
      data-relic-plan-picker
    >
      {#if goals.length === 0}
        <p class="m-0 max-w-[70ch] text-sm text-text-secondary">{$tr("relicPlan.intro")}</p>
      {/if}
      <SearchBox bind:value={query} placeholder={$tr("relicPlan.searchSets")} class="max-w-72" />
      <div
        class="grid gap-1.5 [grid-template-columns:repeat(auto-fill,minmax(min(100%,13rem),1fr))]"
      >
        {#each matches.slice(0, RESULT_LIMIT) as option (option.root)}
          <button
            type="button"
            class="flex min-w-0 items-center gap-2 rounded-[var(--radius-md)] border border-[var(--ui-control-border)] bg-[var(--ui-control-bg)] px-2 py-1 text-left text-sm text-text-primary hover:bg-bg-hover"
            data-relic-plan-option={option.name}
            onclick={() => add(option.root)}
          >
            <span class="flex h-8 w-8 shrink-0 items-center justify-center">
              <ItemImage
                src={option.imageUrl}
                alt=""
                auditKey={option.name}
                cls="!h-8 !w-8 object-contain"
              />
            </span>
            <span class="min-w-0 truncate">{option.label}</span>
          </button>
        {/each}
      </div>
      {#if matches.length === 0}
        <p class="m-0 text-sm text-text-muted">{$tr("relicPlan.noSetFound")}</p>
      {:else if matches.length > RESULT_LIMIT}
        <p class="m-0 text-xs text-text-muted">
          {$tr("relicPlan.moreSets", { count: matches.length - RESULT_LIMIT })}
        </p>
      {/if}
    </div>
  {/if}

  {#if goals.length > 0}
    <div class="grid gap-2.5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,17rem),1fr))]">
      {#each goals as goal (goal.root)}
        {@const price = prices.get(goal.root)}
        <article
          class="flex min-w-0 flex-col gap-2 rounded-[var(--radius-lg)] border border-[var(--ui-panel-border)] bg-[var(--ui-panel-bg)] p-2.5"
          data-relic-plan-goal={goal.name}
        >
          <div class="flex min-w-0 items-center gap-2">
            <button
              type="button"
              class="flex min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-md)] border-0 bg-transparent p-0 text-left text-text-primary hover:text-accent"
              title={$tr("common.open", { name: goal.label })}
              onclick={() => onOpen(goal.root)}
            >
              <span
                class="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-md)] bg-surface-card p-0.5"
              >
                <ItemImage
                  src={goal.imageUrl}
                  alt=""
                  auditKey={goal.name}
                  cls="max-h-full max-w-full object-contain"
                />
              </span>
              <strong class="min-w-0 font-display text-base font-semibold leading-tight"
                >{goal.label}</strong
              >
            </button>
            <span
              class="flex shrink-0 items-center rounded-[var(--radius-md)] border border-[var(--ui-control-border)] bg-[var(--ui-control-bg)]"
            >
              <button
                type="button"
                class="plan-step"
                disabled={goal.count <= 1}
                aria-label={$tr("relicPlan.lessSets", { name: goal.label })}
                onclick={() => setPlanGoal(goal.root, goal.count - 1)}>−</button
              >
              <span class="min-w-5 text-center text-sm font-semibold tabular-nums"
                >{goal.count}</span
              >
              <button
                type="button"
                class="plan-step"
                disabled={goal.count >= MAX_SETS_PER_GOAL}
                aria-label={$tr("relicPlan.moreOfSet", { name: goal.label })}
                onclick={() => setPlanGoal(goal.root, goal.count + 1)}>+</button
              >
            </span>
            <button
              type="button"
              class="plan-step text-text-muted hover:text-danger"
              aria-label={$tr("relicPlan.removeSet", { name: goal.label })}
              data-relic-plan-remove
              onclick={() => setPlanGoal(goal.root, 0)}>&times;</button
            >
          </div>

          <div class="flex flex-wrap gap-1 text-xs">
            {#each goal.parts as part (part.key)}
              <span
                class="plan-chip {PART_STATE[part.state].cls}"
                title={$tr(PART_STATE[part.state].key)}
                data-relic-plan-part={part.state}
                >{part.label}{part.missing > 1 ? ` ×${part.missing}` : ""}</span
              >
            {/each}
          </div>

          <div class="mt-auto flex flex-wrap items-baseline gap-x-2 text-sm">
            {#if goal.chance === null}
              <strong class="font-display text-lg leading-none text-danger"
                >{$tr("relicPlan.blocked")}</strong
              >
              <span class="text-text-muted"
                >{$tr("relicPlan.blockedBy", { parts: lackingNames(goal) })}</span
              >
            {:else if goal.chance === 1 && goal.parts.every((part) => part.missing === 0)}
              <strong class="font-display text-lg leading-none text-success"
                >{$tr("relicPlan.complete")}</strong
              >
              <span class="text-text-muted">{$tr("relicPlan.completeHint")}</span>
            {:else}
              <strong class="font-display text-lg leading-none text-accent-bright"
                >{formatPlanChance(goal.chance, $locale)}</strong
              >
              <span class="text-text-muted">{$tr("relicPlan.chanceHint")}</span>
            {/if}
          </div>

          <div
            class="flex flex-wrap gap-x-4 gap-y-1 border-t border-border-subtle pt-2 text-xs"
            data-relic-plan-prices
          >
            <PlanPlat label={$tr("relicPlan.setPrice")} value={price?.set ?? null} />
            {#if goal.parts.some((part) => part.missing > 0)}
              <PlanPlat label={$tr("relicPlan.missingPrice")} value={price?.rest ?? null} />
            {/if}
          </div>
        </article>
      {/each}
    </div>
  {/if}
</section>

<style>
  .plan-step {
    min-width: 1.75rem;
    min-height: 1.75rem;
    border: 0;
    background: transparent;
    font-size: 1rem;
    line-height: 1;
    cursor: pointer;
  }
  .plan-step:disabled {
    cursor: default;
    opacity: 0.35;
  }
</style>
