<script lang="ts">
  import ItemImage from "../ItemImage.svelte";
  import { formatTimeRemaining } from "../../lib/format.js";
  import { locale, tr, type MessageKey } from "../../lib/i18n.js";
  import { itemLabel } from "../../lib/itemLabel.js";
  import {
    splitEmphasis,
    type RoadmapCard,
    type RoadmapOwnership,
    type RoadmapPart,
    type RoadmapPartStatus,
  } from "../../lib/masteryRoadmapCard.js";
  import type { MasteryRoadmapRecommendation } from "../../lib/masteryRoadmap.js";

  interface Props {
    item: MasteryRoadmapRecommendation;
    card: RoadmapCard;
    nowMs: number;
    onOpen: (item: MasteryRoadmapRecommendation) => void;
  }

  let { item, card, nowMs, onOpen }: Props = $props();

  const OWNERSHIP: Record<RoadmapOwnership, { key: MessageKey; border: string; label: string }> = {
    owned: {
      key: "common.owned",
      border: "border-success/45",
      label: "bg-success/15 text-success",
    },
    foundry: {
      key: "mastery.roadmap.inFoundry",
      border: "border-warning/45",
      label: "bg-warning/15 text-warning",
    },
    missing: {
      key: "mastery.notOwned",
      border: "border-border-subtle",
      label: "bg-surface-hover text-text-secondary",
    },
  };

  const PART_STATE: Record<RoadmapPartStatus, { key: MessageKey; cls: string }> = {
    owned: { key: "common.owned", cls: "border-success bg-success" },
    building: { key: "mastery.roadmap.inFoundry", cls: "border-warning bg-warning" },
    blueprint: { key: "common.blueprintOwnedNotBuilt", cls: "border-warning bg-warning/15" },
    missing: { key: "common.missing", cls: "border-text-muted/60" },
  };

  const ownership = $derived(OWNERSHIP[card.ownership]);
  const todo = $derived(splitEmphasis($tr(card.todo.key, card.todo.params)));
  const progress = $derived(card.progress);
  const progressLabel = $derived.by(() => {
    if (!progress) return "";
    if (progress.kind === "level") {
      return $tr("mastery.roadmap.levelLine", { rank: progress.rank, maxRank: progress.maxRank });
    }
    if (progress.kind === "parts") {
      return $tr("mastery.roadmap.partsCount", { owned: progress.owned, total: progress.total });
    }
    if (progress.ready) return $tr("mastery.roadmap.buildDone");
    return progress.endDate
      ? $tr("mastery.roadmap.timeLeft", { time: formatTimeRemaining(progress.endDate, nowMs) })
      : "";
  });

  function percent(share: number): string {
    return `${Math.max(0, Math.min(1, share)) * 100}%`;
  }

  function formatProbability(value: number | null): string {
    return (value ?? 0).toLocaleString($locale, { style: "percent", maximumFractionDigits: 2 });
  }
</script>

{#snippet partSegment(part: RoadmapPart)}
  <span
    class="flex h-2 min-w-0 flex-1 overflow-hidden rounded-[var(--radius-sm)] border {PART_STATE[
      part.status
    ].cls}"
    title="{part.label}: {$tr(PART_STATE[part.status].key)}"
    data-part-state={part.status}
  >
    {#if part.status === "missing" && part.heldShare > 0}
      <span class="bg-success" style="width: {percent(part.heldShare)}"></span>
    {/if}
  </span>
{/snippet}

<button
  type="button"
  class="grid min-w-0 grid-cols-[6rem_minmax(0,1fr)_auto] items-center gap-3 rounded-[var(--radius-lg)] border border-[var(--ui-panel-border)] bg-[var(--ui-panel-bg)] p-2.5 pr-3.5 text-left text-inherit transition-[border-color,background-color] hover:border-accent-dim hover:bg-bg-hover"
  data-roadmap-card={item.access}
  onclick={() => onOpen(item)}
>
  <span
    class="grid overflow-hidden rounded-[var(--radius-md)] border bg-surface-card {ownership.border}"
    data-roadmap-ownership={card.ownership}
  >
    <span class="flex h-16 items-center justify-center overflow-hidden p-1">
      <ItemImage
        src={item.imageUrl}
        alt={itemLabel(item)}
        auditKey={item.name}
        cls="max-h-full max-w-full object-contain {card.ownership === 'missing'
          ? 'opacity-45 grayscale'
          : ''}"
      />
    </span>
    <span
      class="px-1 py-0.5 text-center font-display text-[0.8rem] font-bold leading-tight {ownership.label}"
      >{$tr(ownership.key)}</span
    >
  </span>

  <span class="grid min-w-0 gap-1">
    <span class="flex min-w-0 items-center gap-1.5">
      <strong class="min-w-0 truncate font-display text-lg leading-tight text-text-primary"
        >{itemLabel(item)}</strong
      >
      {#if item.masteryReq > 0}
        <span
          class="roadmap-tag gap-1 {card.rankLocked
            ? 'border-warning/40 bg-warning/10 text-warning'
            : 'border-border-subtle text-text-muted'}"
          data-roadmap-mr={item.masteryReq}
          data-roadmap-mr-locked={card.rankLocked ? "true" : null}
        >
          {#if card.rankLocked}
            <svg
              viewBox="0 0 10 10"
              fill="none"
              stroke="currentColor"
              stroke-width="1.4"
              class="h-2.5 w-2.5"
              aria-hidden="true"
            >
              <rect x="1.5" y="4.5" width="7" height="4.5" rx="1" />
              <path d="M3 4.5V3a2 2 0 0 1 4 0v1.5" />
            </svg>
          {/if}<span class="roadmap-tag__text">{$tr("rivens.mr", { level: item.masteryReq })}</span>
        </span>
      {/if}
      {#if item.dojoResearch}
        <span
          class="roadmap-tag border-info/40 bg-info/10 text-info"
          data-roadmap-dojo="true"
          title={$tr("mastery.roadmap.dojoResearchTitle")}
          ><span class="roadmap-tag__text">{$tr("mastery.roadmap.dojoResearchTag")}</span></span
        >
      {/if}
    </span>

    <span class="text-[0.93rem] leading-snug text-text-primary" data-roadmap-todo
      >{#each todo as part}{#if part.strong}<strong
            class="font-semibold {card.todo.key === 'mastery.roadmap.todoRankThenMarket'
              ? 'text-warning'
              : 'text-text-heading'}">{part.text}</strong
          >{:else}{part.text}{/if}{/each}</span
    >

    {#if progress}
      <span class="flex items-center gap-2.5">
        {#if progress.kind === "parts"}
          <span class="flex min-w-0 flex-1 gap-[3px]">
            {#each progress.parts as part}{@render partSegment(part)}{/each}
          </span>
        {:else if progress.kind === "level"}
          <span class="flex h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-border-subtle">
            <span class="bg-success" style="width: {percent(progress.rank / progress.maxRank)}"
            ></span>
            <span
              class="bg-success/35"
              style="width: {percent((progress.bankedRank - progress.rank) / progress.maxRank)}"
            ></span>
          </span>
        {:else if progress.share !== null}
          <span class="flex h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-border-subtle">
            <span
              class={progress.ready ? "bg-success" : "bg-warning"}
              style="width: {percent(progress.share)}"
            ></span>
          </span>
        {/if}
        {#if progressLabel}
          <span
            class="min-w-[5.5rem] shrink-0 text-right text-[0.87rem] font-medium tabular-nums text-text-primary"
            data-roadmap-progress>{progressLabel}</span
          >
        {/if}
      </span>
    {/if}

    {#if card.notes.length > 0}
      <span class="flex flex-wrap gap-x-3 text-[0.83rem] leading-snug text-text-muted">
        {#each card.notes as note}
          <span class={note.key === "mastery.roadmap.mrLockedTitle" ? "text-warning" : ""}
            >{$tr(note.key, note.params)}</span
          >
        {/each}
      </span>
    {/if}
  </span>

  <span class="grid min-w-[6.4rem] justify-items-end gap-0.5 text-right text-[0.8rem]">
    <strong class="font-display text-lg leading-tight text-accent"
      >{$tr("mastery.roadmap.xpAmount", {
        amount: item.masteryXpRemaining.toLocaleString($locale),
      })}</strong
    >
    {#if item.access === "platinum" && item.estimatedCost != null}
      <span class="text-[0.87rem] font-medium text-info">{item.estimatedCost}p</span>
      <span class="text-text-muted"
        >{$tr("mastery.roadmap.xpPerPlat", {
          xp: Math.round(item.xpPerPlatinum ?? 0).toLocaleString($locale),
        })}</span
      >
    {:else if item.access === "relics"}
      <span
        class="text-[0.87rem] font-medium text-success"
        title={$tr("mastery.roadmap.relicChanceTitle")}
        >{formatProbability(item.relicProbability)}</span
      >
      <span class="text-text-muted"
        >{item.relevantRelicCount === 1
          ? $tr("mastery.roadmap.relicCountOne", { count: item.relevantRelicCount })
          : $tr("mastery.roadmap.relicCount", { count: item.relevantRelicCount })}</span
      >
    {:else if item.access === "marketBlueprint"}
      {#if item.marketCredits != null}
        <span class="text-[0.87rem] font-medium text-text-primary"
          >{$tr("world.creditsAmount", {
            amount: item.marketCredits.toLocaleString($locale),
          })}</span
        >
      {/if}
      <span class="text-text-muted">{$tr("mastery.roadmap.atMarket")}</span>
    {/if}
  </span>
</button>

<style>
  .roadmap-tag {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    border-width: 1px;
    border-radius: var(--radius-sm);
    height: calc(4rem / 3);
    padding: 0 0.375rem;
    font-family: var(--font-display);
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.03em;
  }
  /* Rajdhani keeps more room above its capitals than below, so centring the line
     box leaves the text high. Trimming to the capitals centres what is seen. */
  .roadmap-tag__text {
    text-box: trim-both cap alphabetic;
  }
  /* At 100% display scale the glyphs snap up to a whole pixel; half a pixel down
     puts them back in the middle. Finer screens need no help. */
  @media (max-resolution: 1.1dppx) {
    .roadmap-tag__text {
      position: relative;
      top: 0.55px;
    }
  }
</style>
