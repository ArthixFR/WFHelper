<script lang="ts">
  import ThemedPanel from "../ThemedPanel.svelte";
  import { itemLabel } from "../../lib/itemLabel.js";
  import { locale, tr } from "../../lib/i18n.js";
  import {
    buildRankBar,
    placeRankMarks,
    ROADMAP_SOURCE_COLORS,
    type RankSource,
  } from "../../lib/masteryRankBar.js";
  import { ROADMAP_SOURCE_LABELS, type RoadmapView } from "../../lib/masteryRoadmapFilter.js";
  import type { MasteryData } from "../../types/inventory.js";

  let {
    stats,
    roadmap = null,
    foundryNote = null,
  }: {
    stats: MasteryData["stats"];
    /** Only the roadmap tab passes it: the bar projects the items it shows. */
    roadmap?: RoadmapView | null;
    foundryNote?: string | null;
  } = $props();

  const format = $derived((value: number) => value.toLocaleString($locale));

  const counts = $derived([
    {
      key: "mastered",
      value: stats.mastered,
      label: $tr("common.mastered"),
      tone: "text-success",
    },
    {
      key: "progress",
      value: stats.inProgress,
      label: $tr("common.inProgress"),
      tone: "text-warning",
    },
    { key: "missing", value: stats.missing, label: $tr("common.missing"), tone: "text-danger" },
    { key: "total", value: stats.total, label: $tr("common.total"), tone: "text-text-primary" },
  ]);
  const masteredPercent = $derived(stats.total > 0 ? (stats.mastered / stats.total) * 100 : 0);

  const gains = $derived(roadmap?.gains ?? []);
  const profile = $derived(stats.profileMastery ?? null);
  const bar = $derived(buildRankBar(profile?.rank, profile?.totalXp, gains));
  const lastSource = $derived(bar?.crossed[bar.crossed.length - 1]?.source ?? "banked");
  const nextRankText = $derived(
    bar
      ? $tr("mastery.mrRemainingXp", { rank: bar.reachedRank + 1, xp: format(bar.xpToNext) })
      : "",
  );
  // Without a usable XP total the game rank stands alone.
  const rankFallback = $derived(
    profile?.percentToNext != null
      ? $tr("mastery.percentToNext", { pct: profile.percentToNext })
      : $tr("mastery.progressUnavailable"),
  );
  const bestValue = $derived(
    roadmap?.entries.find((entry) => entry.source === "platinum")?.item ?? null,
  );

  let barWidth = $state(0);
  // Measured on hidden copies: fonts and text size are user settings.
  let markWidths = $state<Partial<Record<RankSource, number>>>({});
  const markSources = $derived([...new Set((bar?.crossed ?? []).map((entry) => entry.source))]);
  const marks = $derived(bar ? placeRankMarks(bar.crossed, barWidth, markWidths) : []);

  function sourceLabel(source: RankSource): string {
    if (source !== "banked") return $tr(ROADMAP_SOURCE_LABELS[source]);
    const pending = bar ? bar.bankedRank - bar.currentRank : 0;
    return pending > 1
      ? $tr("mastery.bar.testsPending", { count: pending })
      : $tr("mastery.bar.testPending");
  }

  function markTitle(source: RankSource, rank: number, thresholdXp: number): string {
    if (source === "banked") return $tr("mastery.projection.banked", { rank });
    return $tr("mastery.bar.reachedTitle", {
      rank,
      category: sourceLabel(source),
      xp: format(thresholdXp),
    });
  }

  function segmentTitle(source: RankSource, xp: number): string {
    if (source === "banked") return $tr("mastery.bar.totalXp", { xp: format(xp) });
    return `${sourceLabel(source)} ${$tr("mastery.roadmap.xpAmount", { amount: format(xp) })}`;
  }
</script>

{#snippet markBody(rank: number, source: RankSource)}
  <svg
    class="h-[0.6rem] w-[0.55rem] shrink-0"
    viewBox="0 0 11 12"
    fill="none"
    stroke="var(--mark-color)"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"><path d="M1.5 6l4-4 4 4M1.5 10.5l4-4 4 4" /></svg
  >
  <strong class="font-display text-[0.85rem] font-bold leading-tight text-[color:var(--mark-color)]"
    >{$tr("rivens.mr", { level: rank })}</strong
  >
  <span class="text-[0.7rem] font-medium text-text-secondary">{sourceLabel(source)}</span>
{/snippet}

<ThemedPanel className="px-3.5 py-2.5">
  <div data-mastery-summary>
    <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5">
      {#if profile?.rank != null}
        <div class="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5" data-mastery-rank>
          <strong
            class="inline-flex items-center gap-2 whitespace-nowrap font-display text-2xl font-bold leading-none text-text-primary"
          >
            <span>{$tr("rivens.mr", { level: profile.rank })}</span>
            {#if bar && bar.reachedRank > bar.currentRank}
              <svg
                class="h-2.5 w-[0.95rem] text-text-muted"
                viewBox="0 0 18 12"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"><path d="M1 6h15M11 1l5 5-5 5" /></svg
              >
              <span
                style:color={ROADMAP_SOURCE_COLORS[lastSource]}
                data-mastery-reached={bar.reachedRank}
                >{$tr("rivens.mr", { level: bar.reachedRank })}</span
              >
            {/if}
          </strong>
          {#if bar}
            <span class="whitespace-nowrap text-[0.8rem] text-text-secondary"
              >{$tr("mastery.bar.totalXp", { xp: format(bar.totalXp) })}</span
            >
            {#if bar.gainedXp > 0}
              <span class="whitespace-nowrap text-[0.8rem] font-semibold text-text-primary"
                >{$tr("mastery.roadmap.xpAmount", { amount: format(bar.gainedXp) })}</span
              >
            {/if}
          {:else}
            <span class="text-[0.8rem] text-text-secondary">{rankFallback}</span>
          {/if}
          {#if foundryNote}
            <span class="text-[0.8rem] font-semibold text-success">{foundryNote}</span>
          {/if}
        </div>
      {/if}

      <div
        class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-[0.8rem] text-text-secondary"
      >
        <svg
          class="h-[2.35rem] w-[2.35rem] shrink-0"
          viewBox="0 0 42 42"
          role="img"
          aria-label="{masteredPercent.toFixed(1)}% {$tr('common.mastered')}"
          data-mastery-ring
        >
          <title>{masteredPercent.toFixed(1)}% {$tr("common.mastered")}</title>
          <circle
            cx="21"
            cy="21"
            r="18"
            fill="none"
            class="stroke-surface-hover"
            stroke-width="4"
          />
          <circle
            cx="21"
            cy="21"
            r="18"
            fill="none"
            class="stroke-text-primary"
            stroke-width="4"
            pathLength="100"
            stroke-dasharray="100"
            stroke-dashoffset={100 - masteredPercent}
            transform="rotate(-90 21 21)"
          />
          <!-- Floored: 99.6% must not read as a finished collection. -->
          <text
            x="21"
            y="25.5"
            text-anchor="middle"
            class="fill-text-primary font-display text-[13px] font-bold"
            >{Math.floor(masteredPercent)}%</text
          >
        </svg>
        {#each counts as count (count.key)}
          <span class="whitespace-nowrap" data-summary-item={count.key}>
            <strong class="font-display text-[1.05rem] font-bold leading-none {count.tone}"
              >{count.value}</strong
            >
            <span>{count.label}</span>
          </span>
        {/each}
      </div>
    </div>

    {#if bar}
      <div class="flex items-end gap-3.5" data-mastery-rank-bar>
        <div class="relative min-w-0 flex-1">
          <!-- On the roadmap the row stays when empty, or a checkbox would move under the cursor. -->
          <div class="relative {roadmap || marks.length > 0 ? 'h-[2rem]' : 'h-2.5'}">
            {#each markSources as source (source)}
              <span
                class="rank-mark pointer-events-none invisible absolute left-0 top-0"
                aria-hidden="true"
                bind:offsetWidth={markWidths[source]}
                >{@render markBody(bar.reachedRank, source)}</span
              >
            {/each}
            {#each marks as mark (mark.rank)}
              <div
                class="absolute bottom-[0.45rem] -translate-x-1/2"
                style:left="{mark.center}px"
                style:--mark-color={ROADMAP_SOURCE_COLORS[mark.source]}
                title={markTitle(mark.source, mark.rank, mark.thresholdXp)}
                data-mastery-mark={mark.rank}
                data-mark-source={mark.source}
              >
                <div class="rank-mark rank-mark-pop">
                  {@render markBody(mark.rank, mark.source)}
                  <span
                    class="rank-mark-tip"
                    style:left="calc(50% + {mark.tipOffset}px)"
                    aria-hidden="true"
                  ></span>
                </div>
              </div>
            {/each}
          </div>
          <div
            class="relative h-3 overflow-hidden rounded-[var(--radius-sm)] bg-surface-hover"
            role="img"
            aria-label="{$tr('rivens.mr', { level: bar.currentRank })}, {$tr(
              'mastery.bar.totalXp',
              { xp: format(bar.totalXp) },
            )}. {nextRankText}"
            bind:clientWidth={barWidth}
          >
            {#each bar.segments as segment, index (segment.source)}
              <div
                class="absolute inset-y-0 border-0 border-transparent bg-clip-padding transition-[left,width] duration-300 {index >
                0
                  ? 'border-l-2'
                  : ''}"
                style:left="{segment.start}%"
                style:width="{segment.width}%"
                style:background-color={ROADMAP_SOURCE_COLORS[segment.source]}
                title={segmentTitle(segment.source, segment.xp)}
                data-mastery-segment={segment.source}
              ></div>
            {/each}
            {#each bar.crossed as entry (entry.rank)}
              <span
                class="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-bg-deep transition-[left] duration-300"
                style:left="{entry.position}%"
                aria-hidden="true"
              ></span>
            {/each}
          </div>
        </div>
        <span class="shrink-0 whitespace-nowrap text-[0.8rem] leading-3 text-text-secondary"
          >{nextRankText}</span
        >
      </div>
    {/if}

    {#if roadmap}
      <!-- Keeps its height when nothing is left, or the filters below would jump. -->
      <div
        class="mt-2.5 flex min-h-[1.2rem] flex-wrap items-center gap-x-5 gap-y-1 text-[0.8rem] text-text-secondary"
      >
        {#each gains as gain (gain.source)}
          <span
            class="inline-flex items-center gap-1.5 whitespace-nowrap"
            title={gain.count === 1
              ? $tr("mastery.bar.itemCountOne", { count: gain.count })
              : $tr("mastery.bar.itemCount", { count: gain.count })}
            data-mastery-gain={gain.source}
          >
            <span
              class="h-2.5 w-2.5 rounded-[2px]"
              style:background-color={ROADMAP_SOURCE_COLORS[gain.source]}
              aria-hidden="true"
            ></span>
            {$tr(ROADMAP_SOURCE_LABELS[gain.source])}
            <strong class="font-semibold text-text-primary"
              >{$tr("mastery.roadmap.xpAmount", { amount: format(gain.xp) })}</strong
            >
          </span>
        {/each}
        <!-- Gated on a real price: "at 0p" would read as a genuine quote. -->
        {#if bestValue && bestValue.estimatedCost != null}
          <span class="ml-auto text-[0.8rem] text-text-secondary" data-mastery-best-value>
            {$tr("mastery.roadmap.bestValue")}
            <strong class="mx-1 font-semibold text-info">{itemLabel(bestValue)}</strong>
            {$tr("mastery.roadmap.xpPerPlatAt", {
              xp: format(Math.round(bestValue.xpPerPlatinum ?? 0)),
              cost: bestValue.estimatedCost,
            })}
          </span>
        {/if}
      </div>
    {/if}
  </div>
</ThemedPanel>

<style>
  .rank-mark {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    border: 1px solid var(--mark-color, transparent);
    border-radius: var(--radius-md);
    /* Opaque ground: the panel token is transparent under the minimal and border styles. */
    background: var(--surface-tooltip);
    padding: 0.05rem 0.45rem 0.1rem;
    white-space: nowrap;
  }
  .rank-mark.invisible {
    position: absolute;
  }
  .rank-mark-pop {
    animation: rank-mark-pop 0.22s ease-out;
  }
  .rank-mark-tip {
    position: absolute;
    bottom: -0.27rem;
    width: 0.46rem;
    height: 0.46rem;
    border: 1px solid var(--mark-color);
    border-top: none;
    border-left: none;
    background: var(--surface-tooltip);
    transform: translateX(-50%) rotate(45deg);
  }
  @keyframes rank-mark-pop {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.94);
    }
  }
</style>
