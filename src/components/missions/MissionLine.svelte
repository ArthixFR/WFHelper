<script lang="ts">
  import AverageLineChart from "../AverageLineChart.svelte";
  import type { LineChartPoint, LineChartTick } from "../../lib/lineChart.js";

  interface Props {
    title: string;
    points: LineChartPoint[];
    ticks: LineChartTick[];
    domain?: [number, number];
    average: number;
    averageLabel: string;
    valueLabel?: (value: number) => string;
  }

  const { title, points, ...chart }: Props = $props();

  // Drawn at its real width: scaled like an image, it would tower over the panel.
  let width = $state(0);
</script>

<figure class="m-0 flex min-w-0 flex-col gap-1" data-mission-line>
  <figcaption class="text-xs font-semibold uppercase tracking-[0.06em] text-text-muted">
    {title}
  </figcaption>
  <div class="min-h-[190px]" bind:clientWidth={width}>
    {#if width > 0}
      <AverageLineChart {points} {...chart} {width} height={190} />
    {/if}
  </div>
  <ol class="sr-only">
    {#each points as point, i (i)}
      <li>{point.detail}</li>
    {/each}
  </ol>
</figure>
