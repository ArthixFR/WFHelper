<script lang="ts">
  import { onDestroy, onMount } from "svelte";

  import { tr } from "../../lib/i18n.js";
  import { invoke, on } from "../../lib/ipc.js";
  import { log } from "../../lib/log.js";
  import SharedMark from "../SharedMark.svelte";
  import ThemedPanel from "../ThemedPanel.svelte";
  import ArbiTierBadge from "./ArbiTierBadge.svelte";
  import SummaryStrip, { type SummaryStripItem } from "../SummaryStrip.svelte";
  import ArbiSaturationChart from "./ArbiSaturationChart.svelte";
  import ArbiDpmChart from "./ArbiDpmChart.svelte";
  import ArbiRotationGrid from "./ArbiRotationGrid.svelte";
  import ArbiTimeline from "./ArbiTimeline.svelte";
  import ArbiDroneCadenceChart from "./ArbiDroneCadenceChart.svelte";
  import ArbiClearMap from "./ArbiClearMap.svelte";
  import type { ArbiLiveTabPayload } from "../../types/ipc.js";
  import { formatDuration, missionKindLabel } from "../../lib/arbi/arbiChartData.js";
  import { ARBI_MISSION_TYPE_KEYS } from "../../lib/arbi/arbiLabels.js";
  import { hasCadenceData } from "../../lib/arbi/arbiCadence.js";

  let live: ArbiLiveTabPayload | null = null;
  let unsubscribe: (() => void) | null = null;

  // Main only computes the detailed stats while a tab says it is watching.
  onMount(() => {
    unsubscribe = on("arbi-live-updated", (payload) => (live = payload));
    invoke("watchArbiLive", true)
      .then((payload) => (live = payload))
      .catch((err: unknown) => log.warn("[ArbiLive] watch failed:", err));
  });

  onDestroy(() => {
    unsubscribe?.();
    void invoke("watchArbiLive", false).catch(() => {});
  });

  $: overview = live?.overview ?? null;
  $: stats = live?.stats ?? null;
  $: typeLabel = overview
    ? (missionKindLabel(overview) ?? $tr(ARBI_MISSION_TYPE_KEYS[overview.missionType]))
    : "";

  function fixed(value: number | null, decimals: number, suffix = ""): string {
    return value === null ? "–" : `${value.toFixed(decimals)}${suffix}`;
  }

  $: kpiItems = ((): SummaryStripItem[] => {
    if (!overview) return [];
    const vitus =
      overview.expectedVitusMean === null
        ? "–"
        : `${overview.expectedVitusMean.toFixed(1)}${
            overview.expectedVitusStd ? ` ±${overview.expectedVitusStd.toFixed(1)}` : ""
          }`;
    return [
      {
        key: "duration",
        label: $tr("common.duration"),
        value: formatDuration(overview.durationSec),
        subtext: `${overview.rotations} rot.`,
      },
      {
        key: "drones",
        label: $tr("overlay.arbi.droneSpawns"),
        value: overview.drones.toLocaleString(),
      },
      {
        key: "enemies",
        label: $tr("overlay.arbi.enemySpawns"),
        value: overview.totalEnemies.toLocaleString(),
      },
      {
        key: "kpd",
        label: $tr("overlay.arbi.enemiesPerDrone"),
        value: fixed(overview.killsPerDrone, 2),
      },
      {
        key: "interval",
        label: $tr("arbi.kpi.avgInterval"),
        value: fixed(overview.avgDroneIntervalSec, 2, "s"),
      },
      { key: "vitus", label: $tr("overlay.arbi.expectedVitus"), value: vitus },
      {
        key: "vpm",
        label: $tr("arbi.metric.expectedVitusPerMin"),
        value: fixed(overview.expectedVitusPerMin, 2),
      },
      {
        key: "epm",
        label: $tr("arbi.metric.enemiesPerMin"),
        value: fixed(overview.killsPerMin, 1),
      },
      {
        key: "saturation",
        label: $tr("overlay.arbi.saturation"),
        value: fixed(overview.pctTimeAt15Plus, 1, "%"),
      },
    ];
  })();
</script>

<div class="flex flex-col gap-4" data-arbi-live>
  {#if overview}
    <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-1">
      <span
        class="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-success"
      >
        <span class="h-2 w-2 animate-pulse rounded-full bg-success" aria-hidden="true"></span>
        {$tr("overlay.arbi.live")}
        {#if overview.via}<SharedMark name={overview.via} />{/if}
      </span>
      <span class="text-lg font-semibold text-text-primary">{overview.node}</span>
      <ArbiTierBadge tier={overview.tier} size="md" class="self-center" />
      <span class="text-sm text-text-secondary">{typeLabel}</span>
      {#if overview.players.length > 0}
        <span class="text-xs text-text-muted">{overview.players.join(", ")}</span>
      {/if}
    </div>
    <SummaryStrip items={kpiItems} variant="grid" />
    <p class="m-0 px-1 text-xs text-text-muted">{$tr("arbi.live.spawnNote")}</p>

    {#if stats}
      <div class="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <ArbiSaturationChart {stats} />
        <ArbiDpmChart {stats} />
        <ArbiRotationGrid {stats} />
        <ArbiDroneCadenceChart {stats} />
      </div>
      {#if hasCadenceData(stats)}
        <ArbiTimeline {stats} />
      {/if}
      <ArbiClearMap {stats} missionType={overview.missionType} />
    {:else}
      <ThemedPanel className="p-5">
        <p class="m-0 text-sm text-text-muted">
          {$tr(overview.via ? "arbi.live.sharedCharts" : "arbi.live.noCharts")}
        </p>
      </ThemedPanel>
    {/if}
  {:else}
    <ThemedPanel className="p-6">
      <p class="m-0 text-sm font-semibold text-text-primary">{$tr("arbi.live.idleTitle")}</p>
      <p class="mb-0 mt-1 text-sm text-text-muted">{$tr("arbi.live.idleHint")}</p>
    </ThemedPanel>
  {/if}
</div>
