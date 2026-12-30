<script lang="ts">
  import ThemedPanel from "../ThemedPanel.svelte";
  import { itemLabel } from "../../lib/itemLabel.js";
  import { locale, tr } from "../../lib/i18n.js";
  import { persistedBoolean } from "../../lib/persistence.js";
  import {
    buildRankBar,
    placeRankMarks,
    roadmapCategoryXp,
    type RankSource,
    type RoadmapCategory,
  } from "../../lib/masteryRankBar.js";
  import type { MasteryRoadmap } from "../../lib/masteryRoadmap.js";
  import type { MasteryData } from "../../types/inventory.js";

  let {
    stats,
    roadmap = null,
    foundryNote = null,
  }: {
    stats: MasteryData["stats"];
    /** Only the roadmap tab passes it: it adds the categories and their projection. */
    roadmap?: MasteryRoadmap | null;
    foundryNote?: string | null;
  } = $props();

  const easyOnBar = persistedBoolean("mastery-bar-easy", true);
  const relicsOnBar = persistedBoolean("mastery-bar-relics", false);
  const platinumOnBar = persistedBoolean("mastery-bar-platinum", false);

  const SOURCE_COLORS: Record<RankSource, string> = {
    banked: "var(--text-primary)",
    easy: "var(--success)",
    relics: "var(--accent)",
    platinum: "var(--info)",
  };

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

  const categories = $derived.by(() => {
    if (!roadmap) return [];
    const xp = roadmapCategoryXp(roadmap);
    const shared = $relicsOnBar ? xp.relicsAndPlatinum : 0;
    const rows: Array<{
      key: RoadmapCategory;
      label: string;
      xp: number;
      count: number;
      onBar: boolean;
      title: string;
      toggle: () => void;
    }> = [
      {
        key: "easy",
        label: $tr("mastery.roadmap.easy"),
        xp: xp.easy,
        count: roadmap.easy.length,
        onBar: $easyOnBar,
        title: $tr("mastery.roadmap.easyDesc", { count: roadmap.easy.length }),
        toggle: () => easyOnBar.update((value) => !value),
      },
      {
        key: "relics",
        label: $tr("common.relics"),
        xp: xp.relics,
        count: roadmap.relics.length,
        onBar: $relicsOnBar,
        title: $tr("mastery.roadmap.relicsDesc", { count: roadmap.relics.length }),
        toggle: () => relicsOnBar.update((value) => !value),
      },
      {
        key: "platinum",
        label: $tr("common.platinum"),
        xp: xp.platinum - shared,
        count: roadmap.platinum.length,
        onBar: $platinumOnBar,
        title:
          shared > 0
            ? $tr("mastery.bar.overlapTitle", {
                total: format(xp.platinum),
                shared: format(shared),
              })
            : $tr("mastery.roadmap.buyableDesc", { count: roadmap.platinum.length }),
        toggle: () => platinumOnBar.update((value) => !value),
      },
    ];
    return rows;
  });

  const profile = $derived(stats.profileMastery ?? null);
  const bar = $derived(
    buildRankBar(
      profile?.rank,
      profile?.totalXp,
      categories
        .filter((category) => category.onBar)
        .map((category) => ({ category: category.key, xp: category.xp })),
    ),
  );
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
  const bestValue = $derived(roadmap?.platinum[0] ?? null);

  let barWidth = $state(0);
  // Measured on hidden copies: fonts and text size are user settings.
  let markWidths = $state<Partial<Record<RankSource, number>>>({});
  const markSources = $derived([...new Set((bar?.crossed ?? []).map((entry) => entry.source))]);
  const marks = $derived(bar ? placeRankMarks(bar.crossed, barWidth, markWidths) : []);

  function sourceLabel(source: RankSource): string {
    if (source !== "banked") {
      return categories.find((category) => category.key === source)?.label ?? "";
    }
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
    class="h-[0.7rem] w-[0.65rem] shrink-0"
    viewBox="0 0 11 12"
    fill="none"
    stroke="var(--mark-color)"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"><path d="M1.5 6l4-4 4 4M1.5 10.5l4-4 4 4" /></svg
  >
  <strong class="font-display text-base font-bold leading-tight text-[color:var(--mark-color)]"
    >{$tr("rivens.mr", { level: rank })}</strong
  >
  <span class="text-xs font-medium text-text-secondary">{sourceLabel(source)}</span>
{/snippet}

{#snippet categoryBody(category: (typeof categories)[number])}
  <span class="text-sm font-medium text-text-primary">{category.label}</span>
  <strong class="font-display text-base font-bold text-[color:var(--category-color)]"
    >{$tr("mastery.roadmap.xpAmount", { amount: format(category.xp) })}</strong
  >
  <span class="text-xs text-text-secondary"
    >{category.count === 1
      ? $tr("mastery.bar.itemCountOne", { count: category.count })
      : $tr("mastery.bar.itemCount", { count: category.count })}</span
  >
{/snippet}

<ThemedPanel className="px-4 py-3">
  <div data-mastery-summary>
    <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5">
      {#if profile?.rank != null}
        <div class="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5" data-mastery-rank>
          <strong
            class="inline-flex items-center gap-2 whitespace-nowrap font-display text-3xl font-bold leading-none text-text-primary"
          >
            <span>{$tr("rivens.mr", { level: profile.rank })}</span>
            {#if bar && bar.reachedRank > bar.currentRank}
              <svg
                class="h-3 w-[1.1rem] text-text-muted"
                viewBox="0 0 18 12"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"><path d="M1 6h15M11 1l5 5-5 5" /></svg
              >
              <span style:color={SOURCE_COLORS[lastSource]} data-mastery-reached={bar.reachedRank}
                >{$tr("rivens.mr", { level: bar.reachedRank })}</span
              >
            {/if}
          </strong>
          {#if bar}
            <span class="whitespace-nowrap text-sm text-text-secondary"
              >{$tr("mastery.bar.totalXp", { xp: format(bar.totalXp) })}</span
            >
            {#if bar.gainedXp > 0}
              <span class="whitespace-nowrap text-sm font-semibold text-text-primary"
                >{$tr("mastery.roadmap.xpAmount", { amount: format(bar.gainedXp) })}</span
              >
            {/if}
          {:else}
            <span class="text-sm text-text-secondary">{rankFallback}</span>
          {/if}
          {#if foundryNote}
            <span class="text-sm font-semibold text-success">{foundryNote}</span>
          {/if}
        </div>
      {/if}

      <div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm text-text-secondary">
        <svg
          class="h-[2.8rem] w-[2.8rem] shrink-0"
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
            <strong class="font-display text-xl font-bold leading-none {count.tone}"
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
          <div class="relative {roadmap || marks.length > 0 ? 'h-[2.3rem]' : 'h-2.5'}">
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
                style:--mark-color={SOURCE_COLORS[mark.source]}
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
            class="relative h-3.5 overflow-hidden rounded-[var(--radius-sm)] bg-surface-hover"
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
                style:background-color={SOURCE_COLORS[segment.source]}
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
        <span class="shrink-0 whitespace-nowrap text-sm leading-[0.875rem] text-text-secondary"
          >{nextRankText}</span
        >
      </div>
    {/if}

    {#if roadmap}
      <div class="mt-3 flex flex-wrap items-center gap-2">
        <div
          class="flex flex-wrap items-center gap-2"
          role="group"
          aria-label={$tr("mastery.bar.categories")}
        >
          {#each categories as category (category.key)}
            {#if bar}
              <label
                class="category-chip cursor-pointer hover:bg-bg-hover"
                class:on-bar={category.onBar}
                style:--category-color={SOURCE_COLORS[category.key]}
                title={category.title}
                data-mastery-category={category.key}
              >
                <input type="checkbox" checked={category.onBar} onchange={category.toggle} />
                {@render categoryBody(category)}
              </label>
            {:else}
              <span
                class="category-chip"
                style:--category-color={SOURCE_COLORS[category.key]}
                title={category.title}
                data-mastery-category={category.key}>{@render categoryBody(category)}</span
              >
            {/if}
          {/each}
        </div>
        <!-- Gated on a real price: "at 0p" would read as a genuine quote. -->
        {#if bestValue && bestValue.estimatedCost != null}
          <span class="ml-auto text-sm text-text-secondary" data-mastery-best-value>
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
    padding: 0.05rem 0.55rem 0.1rem;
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

  .category-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 2.1rem;
    border: 1px solid var(--ui-control-border);
    border-radius: var(--radius-md);
    background: var(--ui-control-bg);
    padding: 0 0.7rem;
    white-space: nowrap;
  }
  .category-chip.on-bar {
    border-color: color-mix(in oklab, var(--category-color) 60%, transparent);
  }
  .category-chip input:checked {
    border-color: var(--category-color);
    background: var(--category-color);
  }
</style>
