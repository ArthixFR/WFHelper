<script lang="ts">
  import { locale, tr } from "../../lib/i18n.js";
  import { formatNumber } from "../../lib/format.js";
  import type { SyndicateCard } from "../../lib/syndicates/overview.js";
  import ThemedPanel from "../ThemedPanel.svelte";
  import SyndicateSigil from "./SyndicateSigil.svelte";

  let {
    card,
    resetIn,
    onOpen,
  }: {
    card: SyndicateCard;
    resetIn: string;
    onOpen: (tag: string) => void;
  } = $props();

  const rank = $derived.by(() => {
    if (card.kind !== "ranked") return "";
    if (card.neutral) return $tr("syndicates.neutralRank");
    const level = formatNumber(card.level, $locale);
    return card.title
      ? $tr("syndicates.rankTitle", { level, title: card.title })
      : $tr("browse.rankValue", { value: level });
  });
  const target = $derived(card.kind === "rankless" ? card.target : null);
  const scans = $derived.by(() => {
    if (card.kind !== "rankless") return "";
    if (card.scanStatus === "accepted") return $tr("syndicates.accepted");
    if (!target || card.scanStatus === "notAccepted") return $tr("syndicates.notAccepted");
    return $tr("syndicates.scanned", {
      count: formatNumber(target.scans ?? 0, $locale),
      required: formatNumber(target.scansRequired, $locale),
    });
  });
  const limit = $derived(
    card.kind === "ranked" ? card.tierEnd : card.kind === "rankless" ? card.cap : null,
  );
  const daily = $derived(card.daily);
</script>

<article data-syndicate-card={card.tag} class="relative min-w-0" style:--syndicate={card.colour}>
  <ThemedPanel
    className="flex h-full flex-col gap-3 border-l-[3px] border-l-[color:var(--syndicate)] p-4 text-sm text-text-secondary tabular-nums [overflow-wrap:anywhere]"
  >
    <div class="flex items-center gap-3">
      <SyndicateSigil {card} size={48} />
      <div class="min-w-0">
        <h3 class="m-0 text-base font-semibold text-text-heading">
          <button type="button" class="card-button" onclick={() => onOpen(card.tag)}
            >{card.name}</button
          >
        </h3>
        {#if card.kind === "wiki"}
          {#if card.rankCount}
            <span class="text-xs"
              >{$tr("syndicates.rankCount", { count: formatNumber(card.rankCount, $locale) })}</span
            >
          {/if}
        {:else if card.kind === "notJoined"}
          <span class="text-xs text-text-muted" data-syndicate-rank
            >{$tr("syndicates.notJoined")}</span
          >
        {:else if card.kind === "ranked"}
          <span
            data-syndicate-rank={card.level}
            class="mt-1 inline-flex items-center gap-1 rounded bg-[var(--ui-control-bg)] px-2 py-0.5 text-xs"
            class:text-danger={card.negative}
          >
            {rank}
            {#if card.maxRank}
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                class="size-3.5 shrink-0 text-success"
                fill="none"
                stroke="currentColor"
                stroke-width="2"><path d="m2 8 4 4 8-8" /></svg
              >
            {/if}
          </span>
        {/if}
      </div>
    </div>
    {#if card.kind === "wiki"}
      <p class="m-0 truncate" title={card.description}>{card.description}</p>
    {:else if card.kind === "milestone"}
      <p class="m-0" data-syndicate-rank={card.level}>
        {$tr("syndicates.milestone", {
          level: formatNumber(card.level, $locale),
          count: formatNumber(card.rankCount, $locale),
        })}
      </p>
    {:else if card.kind === "ranked" || card.kind === "rankless"}
      <div class="flex flex-col gap-1.5">
        <div>
          <strong
            class="text-xl font-semibold"
            class:text-danger={card.standing < 0}
            class:text-text-heading={card.standing >= 0}
            >{card.standing.toLocaleString($locale)}</strong
          >
          / {limit?.toLocaleString($locale)}
          {#if card.kind === "rankless"}{$tr("syndicates.balance")}{/if}
        </div>
        <div class="standing-track h-1.5 rounded-full">
          <div class="standing-fill h-full rounded-full" style:width="{card.fraction * 100}%"></div>
        </div>
        {#if card.kind === "ranked"}
          <span class="text-xs">
            {#if card.nextLevel === null}
              {$tr("syndicates.highestRank")}
            {:else}
              {$tr("syndicates.toNextRank", {
                amount: card.standingToNext.toLocaleString($locale),
                level: formatNumber(card.nextLevel, $locale),
              })}
            {/if}
          </span>
        {/if}
      </div>
      {#if card.kind === "rankless"}
        <div class="flex flex-wrap justify-between gap-1 text-xs" data-simaris-target>
          <span>{target?.enemyName ?? $tr("syndicates.synthesisTarget")}</span>
          <span>{scans}</span>
        </div>
      {/if}
    {/if}
    {#if daily}
      <span
        class="mt-auto text-right text-xs"
        class:text-text-muted={daily.spent}
        data-syndicate-daily
      >
        {$tr(daily.spent ? "syndicates.dailySpent" : "syndicates.dailyLeft", {
          amount: daily.remaining.toLocaleString($locale),
          time: resetIn,
        })}
      </span>
    {/if}
  </ThemedPanel>
</article>

<style>
  .card-button {
    background: transparent;
    border: 0;
    color: inherit;
    font: inherit;
    padding: 0;
    text-align: start;
  }
  .card-button::after {
    content: "";
    position: absolute;
    inset: 0;
    cursor: pointer;
    border-radius: var(--radius-lg);
  }
  .card-button:is(:hover, :focus-visible)::after {
    outline: 2px solid var(--accent);
  }
  .standing-track {
    background: color-mix(in srgb, var(--text-muted) 25%, transparent);
  }
  .standing-fill {
    background: var(--accent);
  }
</style>
