<script lang="ts">
  import { tr } from "../../lib/i18n.js";
  import AverageLineChart from "../AverageLineChart.svelte";
  import ThemedPanel from "../ThemedPanel.svelte";
  import type { ArbiRunStats } from "../../types/ipc.js";
  import { dpmSeries } from "../../lib/arbi/arbiChartData.js";
  import { indexTicks } from "../../lib/lineChart.js";

  const { stats }: { stats: ArbiRunStats } = $props();

  const series = $derived(dpmSeries(stats));
  const average = $derived(
    series.length ? series.reduce((sum, value) => sum + value, 0) / series.length : 0,
  );
</script>

<ThemedPanel className="flex flex-col p-5">
  <h3 class="m-0 text-sm font-semibold uppercase tracking-wide text-text-secondary">
    {$tr("arbi.dpm.title")}
  </h3>
  <p class="mb-3 mt-1 text-xs text-text-muted">{$tr("arbi.dpm.desc")}</p>

  {#if series.length > 1}
    <AverageLineChart
      points={series.map((value, i) => ({
        x: i + 1,
        value,
        detail: `${$tr("arbi.rotations.round", { n: String(i + 1) })}: ${value.toFixed(1)} DPM`,
      }))}
      ticks={indexTicks(series.map((_, i) => i + 1))}
      {average}
      averageLabel={$tr("common.avg", { value: average.toFixed(1) })}
    />
  {:else}
    <p class="py-4 text-center text-sm text-text-muted">–</p>
  {/if}
</ThemedPanel>
