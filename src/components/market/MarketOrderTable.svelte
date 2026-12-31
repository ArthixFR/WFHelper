<script lang="ts">
  import type { Snippet } from "svelte";

  import { tr } from "../../lib/i18n.js";

  let { children }: { children: Snippet } = $props();
</script>

<div class="order-table-frame">
  <div class="order-table" role="table" data-market-order-table>
    <div class="order-table-head" role="row">
      <span role="columnheader" aria-label={$tr("market.selectForBulk")}></span>
      <span role="columnheader">{$tr("common.item")}</span>
      <span role="columnheader">{$tr("common.price")}</span>
      <span role="columnheader">{$tr("common.quantity")}</span>
      <span role="columnheader">{$tr("common.market")}</span>
      <span role="columnheader">{$tr("market.actions")}</span>
    </div>
    {@render children()}
  </div>
</div>

<style>
  .order-table-frame {
    container: market-orders / inline-size;
    min-width: 0;
  }
  /* Every row is a subgrid of these columns, so the cells line up down the list. */
  .order-table {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) repeat(4, auto);
    column-gap: 0.95rem;
    overflow: hidden;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-xl);
    background: var(--ui-panel-bg);
    box-shadow: var(--ui-panel-shadow);
  }
  .order-table-head {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    padding: 0.45rem 0.8rem;
    background: var(--bg-raised);
    color: var(--text-secondary);
    font-family: var(--font-display);
    font-size: 0.78rem;
    font-weight: 600;
    letter-spacing: 0.03em;
  }

  /* Beside the open order book the columns no longer fit, so each order takes two lines. */
  @container market-orders (max-width: 47rem) {
    .order-table {
      display: block;
    }
    .order-table-head {
      display: none;
    }
  }
</style>
