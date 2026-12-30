<script lang="ts">
  import {
    monoWidth,
    valueTicks,
    type LineChartBand,
    type LineChartPoint,
    type LineChartTick,
  } from "../lib/lineChart.js";

  interface Props {
    /** At least two, in x order. */
    points: readonly LineChartPoint[];
    ticks: readonly LineChartTick[];
    bands?: readonly LineChartBand[];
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
    bands = [],
    domain,
    average,
    averageLabel,
    valueLabel = String,
    width = 440,
    height = 230,
  }: Props = $props();

  /** Above the plot, for the values of the bands. */
  const BAND_HEADER = 18;
  const BAND_NAME_MAX_PX = 24;
  const BAND_NAME_MIN_PX = 9;
  const BAND_VALUE_PX = 11;
  const BAND_MAX_OPACITY = 0.34;

  const MARGIN = $derived({
    top: bands.length > 0 ? BAND_HEADER + 6 : 16,
    right: 14,
    bottom: 24,
    left: 36,
  });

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

  function bandWidth(band: LineChartBand): number {
    return left(band.to) - left(band.from);
  }

  function bandName(band: LineChartBand): { text: string; size: number } {
    const fitted = (text: string) => ({
      text,
      size: Math.min(BAND_NAME_MAX_PX, (bandWidth(band) * 0.85) / monoWidth(text)),
    });
    const full = fitted(band.name.full);
    return full.size >= BAND_NAME_MIN_PX ? full : fitted(band.name.short);
  }

  function bandValue(band: LineChartBand): string {
    const { full, short } = band.value;
    return monoWidth(full) * BAND_VALUE_PX <= bandWidth(band) * 0.9 ? full : short;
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
    {#each bands as band, i (i)}
      {@const name = bandName(band)}
      {@const middle = left(band.from) + bandWidth(band) / 2}
      <!-- Squared, so that zones of close rates still tell apart. -->
      <rect
        x={left(band.from)}
        y={-BAND_HEADER}
        width={bandWidth(band)}
        height={graphHeight + BAND_HEADER}
        rx="4"
        fill="var(--chart-2)"
        fill-opacity={BAND_MAX_OPACITY * band.strength ** 2}
      />
      <text
        x={middle}
        y={graphHeight - 10}
        text-anchor="middle"
        font-size={name.size}
        fill="currentColor"
        fill-opacity="0.28"
        class="text-text-primary">{name.text}</text
      >
      <text
        x={middle}
        y="-6"
        text-anchor="middle"
        font-size={BAND_VALUE_PX}
        fill="currentColor"
        class="text-text-primary">{bandValue(band)}</text
      >
    {/each}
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
    {#each bands as band, i (i)}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <rect
        x={left(band.from)}
        y={-BAND_HEADER}
        width={bandWidth(band)}
        height={graphHeight + BAND_HEADER}
        fill="transparent"
        data-chart-band
        onmousemove={(e) => (tooltip = { text: band.detail, x: e.clientX, y: e.clientY })}
        onmouseleave={() => (tooltip = null)}
      />
    {/each}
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
