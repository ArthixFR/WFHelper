<script lang="ts">
  import PlanPlat from "./PlanPlat.svelte";
  import SegmentedControl from "../SegmentedControl.svelte";
  import SortDirectionIcon from "../SortDirectionIcon.svelte";
  import { PLAN_TIERS, shortPrimeName } from "../../../config/shared/relicPlan.js";
  import { locale, tr as t, type MessageKey } from "../../lib/i18n.js";
  import { itemLabel } from "../../lib/itemLabel.js";
  import { createListDrag } from "../../lib/listDrag.js";
  import { moveIndex } from "../../lib/listOrder.js";
  import { QUALITY_MODES, RELIC_QUALITY_SHORT_KEY, relicTierIcon } from "../../lib/relic.js";
  import { formatPlanChance } from "../../lib/relic/planFormat.js";
  import { partPrice } from "../../lib/relic/planPrices.js";
  import {
    PLAN_SORT_MODES,
    partsToFarm,
    type PlanRelicRow,
    type PlanSortMode,
  } from "../../lib/relic/relicPlan.js";
  import { buildParsedItemFromDb } from "../../lib/parsedItemFromDb.js";
  import { componentOwnership, itemDb, wfmItems } from "../../stores/data.js";
  import { activeRelic, openRelicSimple } from "../../stores/modals.js";
  import { priceCacheRevision } from "../../stores/pricing.js";
  import {
    patchRelicPlan,
    relicPlanSettings,
    toggleExcludedRelic,
    type RelicPlanView,
  } from "../../stores/relicPlan.js";
  import { relicDb } from "../../stores/relics.js";
  import type { RelicGroup, RelicReward } from "../../types/relics.js";

  interface Props {
    view: RelicPlanView;
  }

  const { view }: Props = $props();

  const FARM_RELICS = 4;
  const SORT_KEYS: Record<PlanSortMode, MessageKey> = {
    chance: "relicPlan.sort.chance",
    parts: "relicPlan.sort.parts",
    closest: "relicPlan.sort.closest",
    stock: "relicPlan.sort.stock",
    rare: "relicPlan.sort.rare",
    manual: "relicPlan.sort.manual",
  };
  const TIER_KEYS: Record<string, MessageKey> = {
    all: "common.all",
    Lith: "relics.tier.lith",
    Meso: "relics.tier.meso",
    Neo: "relics.tier.neo",
    Axi: "relics.tier.axi",
  };

  const manual = $derived($relicPlanSettings.sort === "manual");
  const tiers = $derived(
    ["all", ...PLAN_TIERS].map((tier) => ({ value: tier, label: $t(TIER_KEYS[tier]) })),
  );
  const groups = $derived.by(() => {
    const { grouped, tier } = $relicPlanSettings;
    const shown = view.relics.filter((row) => tier === "all" || row.group.tier === tier);
    if (!grouped) return shown.length > 0 ? [{ tier: "", rows: shown }] : [];
    return PLAN_TIERS.map((name) => ({
      tier: name as string,
      rows: shown.filter((row) => row.group.tier === name),
    })).filter(({ rows }) => rows.length > 0);
  });
  /** Row keys top to bottom, as the drag and the arrows see them. */
  const shownKeys = $derived(groups.flatMap(({ rows }) => rows.map((row) => row.group.key)));
  const farm = $derived.by(() => {
    void $priceCacheRevision;
    return partsToFarm(view.needs, $relicDb).map((entry) => ({
      ...entry,
      price: partPrice(entry.part, $wfmItems),
    }));
  });

  const drag = createListDrag({
    rowSelector: "[data-relic-plan-row]",
    indexKey: "relicPlanIndex",
    move: moveRow,
  });

  /** Relics another era hides keep their place behind the ones on screen. */
  function moveRow(from: number, to: number): void {
    const moved = moveIndex(shownKeys, from, to);
    if (moved === shownKeys) return;
    const shown = new Set(shownKeys);
    const hidden = view.relics.map((row) => row.group.key).filter((key) => !shown.has(key));
    patchRelicPlan({ manual: [...moved, ...hidden] });
  }

  function onSort(event: Event): void {
    const sort = (event.currentTarget as HTMLSelectElement).value as PlanSortMode;
    // A first own order starts from the one on screen.
    const manualOrder =
      sort === "manual" && $relicPlanSettings.manual.length === 0
        ? { manual: view.relics.map((row) => row.group.key) }
        : {};
    patchRelicPlan({ sort, descending: true, ...manualOrder });
  }

  function rewardChip(row: PlanRelicRow, reward: RelicReward): string {
    const chance = formatPlanChance(reward.chance / 100, $locale);
    const rare = String(reward.rarity).toLowerCase() === "rare";
    const label = `${shortPrimeName(itemLabel(reward))} ${chance}`;
    return rare ? $t("relicPlan.rarePart", { part: label }) : label;
  }

  /** The plain popup lists where a relic drops; the detailed one only what it holds. */
  function openSources(group: RelicGroup): void {
    const uniqueName = group.qualities.intact?.uniqueName;
    const entry = uniqueName ? $itemDb[uniqueName] : undefined;
    if (!uniqueName || !entry) activeRelic.set(group);
    else openRelicSimple(buildParsedItemFromDb(uniqueName, entry, $componentOwnership));
  }
</script>

<section class="grid min-w-0 gap-3" aria-label={$t("relicPlan.relics")} data-relic-plan-relics>
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h3 class="m-0 font-display text-lg font-semibold text-text-primary">
      {$t("relicPlan.relics")}
    </h3>
    <SegmentedControl
      value={$relicPlanSettings.tier}
      options={tiers}
      onChange={(tier) => patchRelicPlan({ tier })}
    />
  </div>

  <div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
    <span class="shared-sort-controls">
      <span class="shared-sort-label">{$t("common.sort")}</span>
      <span class="sort-control">
        <select
          class="shared-filter-select sort-control-select"
          value={$relicPlanSettings.sort}
          aria-label={$t("common.sort")}
          data-relic-plan-sort
          onchange={onSort}
        >
          {#each PLAN_SORT_MODES as mode (mode)}
            <option value={mode}>{$t(SORT_KEYS[mode])}</option>
          {/each}
        </select>
        {#if !manual}
          <button
            type="button"
            class="sort-control-direction"
            aria-label={$relicPlanSettings.descending
              ? $t("common.sortDirectionDescending")
              : $t("common.sortDirectionAscending")}
            onclick={() => patchRelicPlan({ descending: !$relicPlanSettings.descending })}
          >
            <SortDirectionIcon asc={!$relicPlanSettings.descending} />
          </button>
        {/if}
      </span>
    </span>
    <label class="flex cursor-pointer items-center gap-1.5 text-text-secondary">
      <input
        type="checkbox"
        checked={$relicPlanSettings.grouped}
        onchange={(event) => patchRelicPlan({ grouped: event.currentTarget.checked })}
      />
      {$t("relicPlan.groupByEra")}
    </label>
    {#if manual}
      <span class="text-xs text-text-muted">{$t("relicPlan.manualHint")}</span>
    {/if}
  </div>

  {#each groups as { tier, rows } (tier)}
    <div class="grid gap-1">
      {#if tier}
        <h4 class="m-0 font-display text-base font-semibold text-text-secondary">
          {$t(TIER_KEYS[tier])}
        </h4>
      {/if}
      <div class="overflow-x-auto">
        <table class="plan-table w-full min-w-[34rem] border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th scope="col" class="w-[24%]">{$t("drops.relicSuffix")}</th>
              <th scope="col" class="w-[19%]">{$t("relicPlan.col.stock")}</th>
              <th scope="col">{$t("relicPlan.col.parts")}</th>
              <th scope="col" class="w-[10%] text-right">{$t("common.chance")}</th>
              <th scope="col" class="w-[13%]"><span class="sr-only">{$t("relicPlan.tab")}</span></th
              >
            </tr>
          </thead>
          <tbody>
            {#each rows as row (row.group.key)}
              {@const index = shownKeys.indexOf(row.group.key)}
              <tr
                class:kept={row.excluded}
                data-relic-plan-row={row.group.key}
                data-relic-plan-index={index}
              >
                <th scope="row">
                  <span class="flex items-center gap-1.5">
                    {#if manual}
                      <button
                        type="button"
                        class="plan-grip"
                        aria-label={$t("layout.moveSection", { label: row.group.name })}
                        onpointerdown={(event) => drag.onPointerDown(index, event)}
                        onkeydown={(event) => drag.onKeyDown(index, event)}
                      >
                        <svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true">
                          {#each [3, 8, 13] as y (y)}
                            <circle cx="2.5" cy={y} r="1.3" fill="currentColor" />
                            <circle cx="7.5" cy={y} r="1.3" fill="currentColor" />
                          {/each}
                        </svg>
                      </button>
                    {/if}
                    <button
                      type="button"
                      class="flex min-w-0 items-center gap-2 border-0 bg-transparent p-0 text-left text-text-primary hover:text-accent"
                      onclick={() => activeRelic.set(row.group)}
                    >
                      <img
                        src={relicTierIcon(row.group.tier)}
                        alt=""
                        class="h-7 w-7 shrink-0 object-contain"
                      />
                      <span class="min-w-0">
                        <span class="block font-display text-base font-semibold leading-tight"
                          >{row.group.name}</span
                        >
                        {#if row.group.vaulted}
                          <span class="block text-xs leading-tight text-danger"
                            >{$t("common.vaulted")}</span
                          >
                        {/if}
                      </span>
                    </button>
                  </span>
                </th>
                <td class="text-text-secondary">
                  {#each QUALITY_MODES.filter((quality) => row.counts[quality] > 0) as quality (quality)}
                    <span class="mr-2 whitespace-nowrap tabular-nums"
                      >{$t(RELIC_QUALITY_SHORT_KEY[quality])} ×{row.counts[quality]}</span
                    >
                  {/each}
                </td>
                <td>
                  <span class="flex flex-wrap gap-1 text-xs">
                    {#each row.rewards as reward (reward.name)}
                      <span class="plan-chip border-accent/50 bg-accent/10 text-accent"
                        >{rewardChip(row, reward)}</span
                      >
                    {/each}
                  </span>
                </td>
                <td class="text-right font-semibold tabular-nums text-text-primary"
                  >{formatPlanChance(row.chance, $locale)}</td
                >
                <td class="text-right">
                  <button
                    type="button"
                    class="border-0 bg-transparent p-0 text-xs text-text-muted underline underline-offset-2 hover:text-accent"
                    aria-pressed={row.excluded}
                    title={$t("relicPlan.keepHint")}
                    data-relic-plan-keep
                    onclick={() => toggleExcludedRelic(row.group.key)}
                    >{$t(row.excluded ? "relicPlan.putBack" : "relicPlan.keep")}</button
                  >
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </div>
  {:else}
    <p class="m-0 text-sm text-text-muted">{$t("relicPlan.noRelics")}</p>
  {/each}

  {#if farm.length > 0}
    <div
      class="grid gap-2 rounded-[var(--radius-lg)] border border-[var(--ui-panel-border)] bg-[var(--ui-panel-bg)] p-3"
      data-relic-plan-farm
    >
      <h3 class="m-0 font-display text-lg font-semibold text-text-primary">
        {$t("relicPlan.farm")}
      </h3>
      <p class="m-0 text-xs text-text-muted">{$t("relicPlan.farmHint")}</p>
      {#each farm as { part, open, vaulted, price } (part.key)}
        <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm">
          <span class="plan-chip border-danger/50 bg-danger/10 text-xs text-danger"
            >{shortPrimeName(itemLabel(part.reward))}{part.missing > 1
              ? ` ×${part.missing}`
              : ""}</span
          >
          <PlanPlat value={price} />
          <span class="text-text-secondary"
            >{$t(open.length > 0 ? "relicPlan.farmOpen" : "relicPlan.farmVaulted")}</span
          >
          {#each (open.length > 0 ? open : vaulted).slice(0, FARM_RELICS) as group (group.key)}
            <button
              type="button"
              class="border-0 bg-transparent p-0 text-text-primary underline underline-offset-2 hover:text-accent"
              onclick={() => openSources(group)}>{group.name}</button
            >
          {/each}
        </div>
      {/each}
    </div>
  {/if}
</section>

<style>
  .plan-table th,
  .plan-table td {
    border-bottom: 1px solid var(--border-subtle);
    padding: 0.35rem 0.5rem;
    text-align: left;
    vertical-align: middle;
    font-weight: inherit;
  }
  .plan-table thead th {
    padding-block: 0.15rem;
    color: var(--text-muted);
    font-size: 0.75rem;
  }
  .plan-table :is(th, td).text-right {
    text-align: right;
  }
  .plan-table tr.kept > :not(:last-child) {
    opacity: 0.45;
  }
  .plan-grip {
    display: inline-flex;
    cursor: grab;
    touch-action: none;
    border: 0;
    background: transparent;
    padding: 0.25rem;
    color: var(--text-muted);
  }
  .plan-grip:active {
    cursor: grabbing;
  }
</style>
