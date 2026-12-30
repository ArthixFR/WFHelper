<script lang="ts">
  import { compareItemLabels, itemLabel } from "../../lib/itemLabel.js";
  import HeaderTabs from "../HeaderTabs.svelte";
  import MasteryRoadmapCard from "./MasteryRoadmapCard.svelte";
  import SearchBox from "../SearchBox.svelte";
  import { readStorage, writeStorage } from "../../lib/persistence.js";
  import { tr } from "../../lib/i18n.js";
  import { describeRoadmapCard } from "../../lib/masteryRoadmapCard.js";
  import { clockStore } from "../../lib/timers.js";
  import { itemDb } from "../../stores/data.js";
  import type { MasteryRoadmap, MasteryRoadmapRecommendation } from "../../lib/masteryRoadmap.js";

  type RoadmapMode = "easy" | "relics" | "platinum";
  type RoadmapSort = "recommended" | "xp" | "price";

  const MODE_TAB_KEY = "wf_mastery_roadmap_tab";
  // Foundry timers read in minutes, so a finer tick would only redraw every card.
  const clock = clockStore(60_000);

  export let roadmap: MasteryRoadmap;
  export let currentRank: number | null = null;
  export let onOpen: (item: MasteryRoadmapRecommendation) => void;

  $: MODE_TABS = [
    { key: "easy", label: $tr("mastery.roadmap.easy") },
    { key: "relics", label: $tr("mastery.roadmap.fromRelics") },
    { key: "platinum", label: $tr("mastery.roadmap.withPlatinum") },
  ];

  function restoreMode(): RoadmapMode {
    const raw = readStorage(MODE_TAB_KEY);
    return raw === "relics" || raw === "platinum" ? raw : "easy";
  }

  let mode: RoadmapMode = restoreMode();
  let sort: RoadmapSort = "recommended";
  let category = "all";
  let search = "";

  $: source =
    mode === "easy" ? roadmap.easy : mode === "relics" ? roadmap.relics : roadmap.platinum;
  $: categories = [
    ...new Set(
      [...roadmap.easy, ...roadmap.relics, ...roadmap.platinum].map((item) => item.category),
    ),
  ].sort((a, b) => a.localeCompare(b));
  $: visible = source
    .filter((item) => category === "all" || item.category === category)
    // Match both: the list shows the localized name but traders search in English.
    .filter((item) => {
      const needle = search.trim().toLowerCase();
      return (
        item.name.toLowerCase().includes(needle) || itemLabel(item).toLowerCase().includes(needle)
      );
    })
    .sort((a, b) => {
      if (sort === "xp") {
        return b.masteryXpRemaining - a.masteryXpRemaining || compareItemLabels(a, b);
      }
      if (sort === "price") {
        return (
          (a.estimatedCost ?? Number.POSITIVE_INFINITY) -
            (b.estimatedCost ?? Number.POSITIVE_INFINITY) || compareItemLabels(a, b)
        );
      }
      return 0;
    });

  function selectMode(value: string): void {
    mode = value as RoadmapMode;
    writeStorage(MODE_TAB_KEY, mode);
    sort = "recommended";
  }
</script>

<div class="grid gap-3" data-tour="mastery-roadmap">
  <div class="view-sticky-filters grid gap-2">
    <div class="flex flex-wrap items-end border-b border-border-subtle">
      <HeaderTabs options={MODE_TABS} activeKey={mode} onSelect={selectMode} />
      <div class="ml-auto flex flex-wrap items-center justify-end gap-2 pb-2">
        <SearchBox value={search} onValueChange={(value) => (search = value)} />
        <label class="shared-filter-sort">
          <span>{$tr("common.category")}</span>
          <select class="shared-filter-select" bind:value={category}>
            <option value="all">{$tr("common.all")}</option>
            {#each categories as option}
              <option value={option}>{option}</option>
            {/each}
          </select>
        </label>
        <label class="shared-filter-sort">
          <span>{$tr("common.sort")}</span>
          <select class="shared-filter-select" bind:value={sort}>
            <option value="recommended">{$tr("common.recommended")}</option>
            <option value="xp">{$tr("mastery.roadmap.sortMostXp")}</option>
            {#if mode === "platinum"}<option value="price"
                >{$tr("mastery.roadmap.sortLowestPrice")}</option
              >{/if}
          </select>
        </label>
      </div>
    </div>
  </div>

  {#if visible.length === 0}
    <div class="empty-state"><p>{$tr("mastery.roadmap.noItemsMatch")}</p></div>
  {:else}
    <div class="grid [grid-template-columns:repeat(auto-fill,minmax(min(100%,30rem),1fr))] gap-2">
      {#each visible as item (`${item.uniqueName || item.internalName}-${item.access}`)}
        <MasteryRoadmapCard
          {item}
          card={describeRoadmapCard(item, {
            currentRank,
            itemDb: $itemDb || {},
            nowMs: $clock,
          })}
          nowMs={$clock}
          {onOpen}
        />
      {/each}
    </div>
  {/if}
</div>
