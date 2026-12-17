<script lang="ts">
  import { tr } from "../../lib/i18n.js";
  import type { ArbiTier } from "../../../config/shared/arbiTiers.js";

  interface Props {
    tier: ArbiTier | null;
    /** xs fits inline in a dense row, md spells the tier out ("S tier"). */
    size?: "xs" | "sm" | "md";
    class?: string;
  }

  const { tier, size = "sm", class: className = "" }: Props = $props();

  const TONE: Record<ArbiTier, string> = {
    S: "border-warning/60 bg-warning/15 text-warning",
    A: "border-success/50 bg-success/10 text-success",
    B: "border-info/50 bg-info/10 text-info",
    C: "border-border bg-surface-hover text-text-secondary",
    D: "border-danger/40 bg-danger/10 text-danger",
    F: "border-border/60 bg-transparent text-text-muted",
  };

  const SIZE = {
    xs: "h-4 min-w-4 px-0.5 text-[10px]",
    sm: "h-5 min-w-5 px-1 text-[11px]",
    md: "h-6 px-2 text-xs",
  } as const;
</script>

{#if tier}
  <span
    class="inline-flex shrink-0 items-center justify-center rounded border font-display font-bold leading-none tracking-[0.04em] {TONE[
      tier
    ]} {SIZE[size]} {className}"
    data-arbi-tier={tier}
    title={tier === "F" ? $tr("arbi.tier.titleUnrated") : $tr("arbi.tier.title", { tier })}
    >{size === "md" ? $tr("arbi.tier.label", { tier }) : tier}</span
  >
{/if}
