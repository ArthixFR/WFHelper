<script lang="ts">
  import MasteryRoadmapCard from "./MasteryRoadmapCard.svelte";
  import SearchBox from "../SearchBox.svelte";
  import ThemedPanel from "../ThemedPanel.svelte";
  import { locale, tr, type MessageKey } from "../../lib/i18n.js";
  import { ROADMAP_SOURCE_COLORS } from "../../lib/masteryRankBar.js";
  import { ROADMAP_SOURCES, type MasteryRoadmapRecommendation } from "../../lib/masteryRoadmap.js";
  import { describeRoadmapCard } from "../../lib/masteryRoadmapCard.js";
  import {
    emptyRoadmapFilter,
    isRoadmapFilterEmpty,
    RELIC_CHANCE_STEPS,
    ROADMAP_FAMILIES,
    ROADMAP_SOURCE_LABELS,
    sortRoadmapEntries,
    toggled,
    type RoadmapFamily,
    type RoadmapFilter,
    type RoadmapSort,
    type RoadmapView,
  } from "../../lib/masteryRoadmapFilter.js";
  import { clockStore } from "../../lib/timers.js";
  import { createWindowedGrid } from "../../lib/windowedGrid.js";
  import { itemDb } from "../../stores/data.js";
  import {
    roadmapFilter,
    roadmapMinRelicChance,
    roadmapRelicsFirst,
  } from "../../stores/masteryRoadmapFilter.js";

  interface Props {
    view: RoadmapView;
    /** Item categories on the roadmap, in display order. */
    categories: string[];
    search: string;
    currentRank?: number | null;
    onOpen: (item: MasteryRoadmapRecommendation) => void;
  }

  let { view, categories, search = $bindable(), currentRank = null, onOpen }: Props = $props();

  interface FilterOption {
    key: string;
    label: string;
    title?: string;
    color?: string;
    count: number;
    selected: boolean;
    toggle: () => void;
  }

  interface FilterGroup {
    key: keyof RoadmapFilter;
    label: string;
    options: FilterOption[];
  }

  const FAMILY_LABELS: Record<RoadmapFamily, MessageKey> = {
    prime: "common.prime",
    lich: "mastery.viewAdversary",
    other: "mastery.roadmap.familyOther",
  };
  // Main names the categories in English; anything new shows as it comes.
  const CATEGORY_LABELS: Record<string, MessageKey> = {
    Warframes: "mastery.category.warframes",
    Primary: "adversary.slot.primary",
    Secondary: "adversary.slot.secondary",
    Melee: "rivens.type.melee",
    Companions: "mastery.category.companions",
    Archwing: "mastery.category.archwing",
    Amps: "mastery.category.amps",
    Necramech: "mastery.category.necramech",
    Misc: "inventory.tab.misc",
  };

  // Foundry timers read in minutes, so a finer tick would only redraw every card.
  const clock = clockStore(60_000);

  let sort = $state<RoadmapSort>("recommended");
  let root = $state<HTMLElement | null>(null);

  const entries = $derived(sortRoadmapEntries(view.entries, sort));
  const filtered = $derived(!isRoadmapFilterEmpty($roadmapFilter) || search.trim() !== "");

  // A fresh account has several hundred cards; only the rows near the viewport mount.
  const grid = createWindowedGrid();
  $effect(() => {
    grid.setItems(entries.length, JSON.stringify([$roadmapFilter, search, sort]));
  });
  const visible = $derived(entries.slice($grid.start, $grid.end));

  const groups = $derived.by((): FilterGroup[] => {
    const filter = $roadmapFilter;
    const sourceTitles: Record<(typeof ROADMAP_SOURCES)[number], MessageKey> = {
      easy: "mastery.roadmap.easyDesc",
      relics: "mastery.roadmap.relicsDesc",
      platinum: "mastery.roadmap.buyableDesc",
      hunt: "mastery.roadmap.huntDesc",
    };
    return [
      {
        key: "sources",
        label: $tr("mastery.roadmap.filterSource"),
        options: ROADMAP_SOURCES.map((source) => ({
          key: source,
          label: $tr(ROADMAP_SOURCE_LABELS[source]),
          title: $tr(sourceTitles[source], { count: view.counts.sources[source] }),
          color: ROADMAP_SOURCE_COLORS[source],
          count: view.counts.sources[source],
          selected: filter.sources.includes(source),
          toggle: () => roadmapFilter.set({ ...filter, sources: toggled(filter.sources, source) }),
        })),
      },
      {
        key: "families",
        label: $tr("mastery.roadmap.filterFamily"),
        options: ROADMAP_FAMILIES.map((family) => ({
          key: family,
          label: $tr(FAMILY_LABELS[family]),
          count: view.counts.families[family],
          selected: filter.families.includes(family),
          toggle: () =>
            roadmapFilter.set({ ...filter, families: toggled(filter.families, family) }),
        })),
      },
      {
        key: "categories",
        label: $tr("common.type"),
        options: categories.map((category) => ({
          key: category,
          label: CATEGORY_LABELS[category] ? $tr(CATEGORY_LABELS[category]) : category,
          count: view.counts.categories[category] ?? 0,
          selected: filter.categories.includes(category),
          toggle: () =>
            roadmapFilter.set({ ...filter, categories: toggled(filter.categories, category) }),
        })),
      },
    ];
  });

  function showAll(group: keyof RoadmapFilter): void {
    roadmapFilter.update((filter) => ({ ...filter, [group]: [] }));
  }

  function reset(): void {
    roadmapFilter.set(emptyRoadmapFilter());
    search = "";
  }

  function percentLabel(value: number): string {
    return (value / 100).toLocaleString($locale, { style: "percent" });
  }
</script>

{#snippet chip(option: FilterOption)}
  <button
    type="button"
    class="roadmap-chip"
    class:is-on={option.selected}
    style:--chip-color={option.color ?? "var(--accent)"}
    aria-pressed={option.selected}
    disabled={option.count === 0 && !option.selected}
    title={option.title}
    data-roadmap-option={option.key}
    onclick={option.toggle}
  >
    <svg class="roadmap-chip__box" viewBox="0 0 13 13" fill="none" aria-hidden="true">
      <rect x="0.75" y="0.75" width="11.5" height="11.5" rx="2.5" stroke-width="1.5" />
      {#if option.selected}
        <path
          d="M3.4 6.8l2.1 2.1 4.1-4.6"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      {/if}
    </svg>
    {option.label}
    <span class="text-text-muted" data-roadmap-option-count>{option.count}</span>
  </button>
{/snippet}

<div class="grid gap-3" data-tour="mastery-roadmap" bind:this={root}>
  <div class="view-sticky-filters roadmap-filters">
    <ThemedPanel className="grid gap-2 px-3.5 py-2.5">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
        <strong
          class="font-display text-base font-bold leading-tight text-text-primary"
          aria-live="polite"
          data-roadmap-shown={entries.length}
          >{entries.length === 1
            ? $tr("mastery.roadmap.shownOne", { count: entries.length })
            : $tr("mastery.roadmap.shown", { count: entries.length })}</strong
        >
        {#if filtered}
          <button
            type="button"
            class="text-[0.8rem] font-medium text-accent underline underline-offset-4 hover:text-accent-bright"
            data-roadmap-reset
            onclick={reset}>{$tr("common.reset")}</button
          >
        {/if}
        <div class="ml-auto flex flex-wrap items-center justify-end gap-2">
          <SearchBox bind:value={search} />
          <label class="shared-filter-sort">
            <span>{$tr("common.sort")}</span>
            <select class="shared-filter-select" bind:value={sort}>
              <option value="recommended">{$tr("common.recommended")}</option>
              <option value="xp">{$tr("mastery.roadmap.sortMostXp")}</option>
              <option value="price">{$tr("mastery.roadmap.sortLowestPrice")}</option>
            </select>
          </label>
        </div>
      </div>

      <div class="flex flex-wrap gap-x-6 gap-y-2">
        {#each groups.filter((entry) => entry.options.length > 0) as group (group.key)}
          <div
            class="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label={group.label}
            data-roadmap-group={group.key}
          >
            <span class="roadmap-row-label">{group.label}</span>
            <button
              type="button"
              class="roadmap-chip"
              class:is-all={$roadmapFilter[group.key].length === 0}
              aria-pressed={$roadmapFilter[group.key].length === 0}
              data-roadmap-option="all"
              onclick={() => showAll(group.key)}>{$tr("common.all")}</button
            >
            {#each group.options as option (option.key)}{@render chip(option)}{/each}
          </div>
        {/each}
      </div>

      <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5" data-roadmap-priority>
        <span class="roadmap-row-label">{$tr("mastery.roadmap.priority")}</span>
        <label
          class="inline-flex min-h-[1.8rem] items-center gap-2 text-[0.8rem] font-medium text-text-primary"
          title={$tr("mastery.roadmap.relicsFirstTitle")}
        >
          <input type="checkbox" bind:checked={$roadmapRelicsFirst} />
          {$tr("mastery.roadmap.relicsFirst")}
        </label>
        <select
          class="shared-filter-select disabled:opacity-50"
          aria-label={$tr("mastery.roadmap.minChanceLabel")}
          disabled={!$roadmapRelicsFirst}
          bind:value={$roadmapMinRelicChance}
        >
          {#each RELIC_CHANCE_STEPS as step (step)}
            <option value={step}
              >{$tr("mastery.roadmap.minChance", { chance: percentLabel(step) })}</option
            >
          {/each}
        </select>
        {#if view.twoWay.total > 0}
          <span class="text-[0.8rem] text-text-muted" data-roadmap-two-way
            >{$roadmapRelicsFirst
              ? $tr("mastery.roadmap.twoWaySplit", {
                  relics: view.twoWay.relics,
                  platinum: view.twoWay.total - view.twoWay.relics,
                })
              : $tr("mastery.roadmap.twoWayBoth", { count: view.twoWay.total })}</span
          >
        {/if}
      </div>
    </ThemedPanel>
  </div>

  {#if entries.length === 0}
    <div class="empty-state">
      <p>{$tr(filtered ? "mastery.roadmap.noItemsMatch" : "mastery.roadmap.nothingLeft")}</p>
    </div>
  {:else}
    <div
      class="grid [grid-template-columns:repeat(auto-fill,minmax(min(100%,30rem),1fr))] gap-2"
      use:grid.attach={root}
    >
      {#if $grid.topSpacer !== null}
        <div class="col-span-full" data-grid-spacer style:height="{$grid.topSpacer}px"></div>
      {/if}
      {#each visible as entry (entry.item.uniqueName || entry.item.internalName)}
        <MasteryRoadmapCard
          {entry}
          card={describeRoadmapCard(entry.item, {
            currentRank,
            itemDb: $itemDb || {},
            nowMs: $clock,
          })}
          nowMs={$clock}
          {onOpen}
        />
      {/each}
      {#if $grid.bottomSpacer !== null}
        <div class="col-span-full" data-grid-spacer style:height="{$grid.bottomSpacer}px"></div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .roadmap-filters {
    padding-bottom: 0.25rem;
  }
  /* On a small window the pinned panel would cover the cards it filters. */
  @media (max-height: 850px), (max-width: 1250px) {
    .roadmap-filters {
      position: static;
    }
  }
  .roadmap-row-label {
    min-width: 4rem;
    font-family: var(--font-display);
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .roadmap-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    height: 1.8rem;
    border: 1px solid var(--ui-control-border);
    border-radius: var(--radius-md);
    background: var(--ui-control-bg);
    padding: 0 0.6rem 0 0.5rem;
    font-size: 0.8rem;
    font-weight: 500;
    white-space: nowrap;
    color: var(--text-secondary);
    transition:
      border-color 0.15s ease,
      background-color 0.15s ease,
      color 0.15s ease;
  }
  .roadmap-chip:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-primary);
  }
  .roadmap-chip:disabled {
    opacity: 0.45;
  }
  .roadmap-chip.is-on {
    border-color: var(--chip-color);
    background: color-mix(in oklab, var(--chip-color) 16%, var(--ui-control-bg));
    color: var(--text-primary);
  }
  .roadmap-chip.is-all {
    border-color: var(--accent);
    background: var(--accent-glow);
    color: var(--accent);
  }
  .roadmap-chip__box {
    width: 0.75rem;
    height: 0.75rem;
    flex-shrink: 0;
  }
  .roadmap-chip__box rect {
    stroke: var(--chip-color);
  }
  .is-on .roadmap-chip__box rect {
    fill: var(--chip-color);
  }
  .roadmap-chip__box path {
    stroke: var(--text-on-accent);
  }
</style>
