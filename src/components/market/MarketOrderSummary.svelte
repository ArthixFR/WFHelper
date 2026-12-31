<script lang="ts">
  import { tr } from "../../lib/i18n.js";

  export let isRankedListing = false;
  export let modVariant = false;
  export let summaryRank: number | null = null;
  export let wtsLabel = "-";
  export let wtbLabel = "-";
  export let medianLabel = "-";

  $: rankSuffix = summaryRank != null ? ` R${summaryRank}` : "";
</script>

{#if modVariant || (isRankedListing && summaryRank != null)}
  <div class="market-summary">
    <span class="market-summary-line">
      <small>{$tr("browse.col.sell")}{rankSuffix}</small>
      <strong>{wtsLabel}</strong>
    </span>
    <span class="market-summary-line">
      <small>{$tr("browse.col.buy")}{rankSuffix}</small>
      <strong>{wtbLabel}</strong>
    </span>
  </div>
{:else}
  <div class="market-summary">
    <span class="market-summary-line" title={$tr("market.averageSale48h")}>
      <small>{$tr("market.average48hShort")}</small>
      <strong>{medianLabel}</strong>
    </span>
  </div>
{/if}

<style>
  .market-summary {
    display: grid;
    width: max-content;
    grid-template-columns: auto auto;
    gap: 0.09rem 0.5rem;
  }
  .market-summary-line {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    align-items: baseline;
    white-space: nowrap;
  }
  .market-summary-line small {
    color: var(--text-secondary);
    font-size: 0.78rem;
    line-height: 1.2;
  }
  .market-summary-line strong {
    color: var(--text-primary);
    font-family: var(--font-display);
    font-size: 0.95rem;
    line-height: 1.15;
  }
</style>
