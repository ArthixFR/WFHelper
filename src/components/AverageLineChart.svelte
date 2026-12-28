<script lang="ts">
  import { valueTicks, type LineChartPoint, type LineChartTick } from "../lib/lineChart.js";

  interface Props {
    /** At least two, in x order. */
    points: readonly LineChartPoint[];
    ticks: readonly LineChartTick[];
    /** The x axis span; the points' own when left out. */
    domain?: readonly [number, number];
    average: number;
    averageLabel: string;
    valueLabel?: (value: number) => string;
    width?: number;
    height?: number;
  }

  const {
    points,
    ticks,
    domain,
    average,
    averageLabel,
    valueLabel = String,
    width = 440,
    height = 230,
  }: Props = $props();

  const MARGIN = { top: 16, right: 14, bottom: 24, left: 36 };

  let tooltip = $state<{ text: string; x: number; y: number } | null>(null);

  const graphWidth = $derived(width - MARGIN.left - MARGIN.right);
  const graphHeight = $derived(height - MARGIN.top - MARGIN.bottom);
  const min = $derived(Math.floor(Math.min(...points.map((point) => point.value))));
  const max = $derived(Math.ceil(Math.max(...points.map((point) => point.value))));
  const from = $derived(domain?.[0] ?? points[0]?.x ?? 0);
  const to = $derived(domain?.[1] ?? points[points.length - 1]?.x ?? 1);
  const path = $derived(
    points.map((p, i) => `${i === 0 ? "M" : "L"} ${left(p.x)},${top(p.value)}`).join(" "),
  );

  function left(x: number): number {
    return ((x - from) / (to - from || 1)) * graphWidth;
  }

  function top(value: number): number {
    return graphHeight - ((value - min) / (max - min || 1)) * graphHeight;
  }

  function anchor(x: number): "start" | "middle" | "end" {
    if (x <= from) return "start";
    return x >= to ? "end" : "middle";
  }
</script>

{#if tooltip}
  <div
    class="pointer-events-none fixed z-[500] whitespace-nowrap rounded-[var(--radius-sm)] border border-border-strong bg-bg-raised px-2.5 py-1 text-xs text-text-primary shadow-[var(--ui-panel-shadow)]"
    style="left:{tooltip.x + 14}px; top:{tooltip.y - 34}px"
    aria-hidden="true"
    data-chart-tooltip
  >
    {tooltip.text}
  </div>
{/if}

<svg viewBox="0 0 {width} {height}" class="block w-full font-mono text-[10px]" aria-hidden="true">
  <g transform="translate({MARGIN.left}, {MARGIN.top})">
    {#each valueTicks(min, max) as tick, i (i)}
      <line
        x1="0"
        y1={top(tick)}
        x2={graphWidth}
        y2={top(tick)}
        stroke="rgba(255,255,255,0.1)"
        stroke-width="1"
      />
      <text x="-6" y={top(tick)} dy="3" text-anchor="end" fill="var(--text-muted, #888)"
        >{valueLabel(tick)}</text
      >
    {/each}
    <path d={path} fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" />
    <line
      x1="0"
      y1={top(average)}
      x2={graphWidth}
      y2={top(average)}
      stroke="currentColor"
      stroke-width="1"
      stroke-dasharray="4"
      opacity="0.8"
      class="text-text-primary"
    />
    <text
      x={graphWidth}
      y={top(average) - 6}
      text-anchor="end"
      fill="currentColor"
      class="text-text-primary"
      font-size="11">{averageLabel}</text
    >
    {#each points as point, i (i)}
      <circle cx={left(point.x)} cy={top(point.value)} r="2.5" fill="var(--accent)" />
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <circle
        cx={left(point.x)}
        cy={top(point.value)}
        r="8"
        fill="transparent"
        style="cursor:pointer"
        data-chart-point
        onmouseenter={(e) => (tooltip = { text: point.detail, x: e.clientX, y: e.clientY })}
        onmouseleave={() => (tooltip = null)}
      />
    {/each}
    {#each ticks as tick, i (i)}
      <text
        x={left(tick.x)}
        y={graphHeight + 15}
        text-anchor={anchor(tick.x)}
        fill="var(--text-muted, #888)">{tick.label}</text
      >
    {/each}
  </g>
</svg>
