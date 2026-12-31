<script lang="ts">
  import { onDestroy } from "svelte";
  import {
    bestOrderPrice,
    normalizePerTrade,
    WFM_MOD_VARIANTS,
  } from "../../../config/shared/wfmOrders.js";
  import { fetchItemOrderBookBySlug } from "../../lib/wfm/orderBook.js";
  import { PLATINUM_ICON_URL } from "../../lib/assetUrls.js";
  import MarketOrderSummary from "./MarketOrderSummary.svelte";
  import MarketIcon from "./MarketIcon.svelte";
  import MarketThumb from "./MarketThumb.svelte";
  import OrderStepper from "./OrderStepper.svelte";
  import { isRankedGroup } from "../../../config/shared/numeric.js";
  import { tr } from "../../lib/i18n.js";
  import type { InventoryViewItem } from "../../lib/inventoryMarket.js";
  import { listingWarning, type ListingInventoryMatch } from "../../lib/marketListing.js";
  import type { OrderModalHint, WfmOrder } from "../../types/market.js";

  export let order: WfmOrder;
  export let item: (InventoryViewItem & { sourceOrderId?: string }) | null = null;
  export let selected = false;
  export let onSelectChange: (orderId: string, checked: boolean) => void;
  export let onOpen: (order: WfmOrder) => void;
  export let onEdit: (order: WfmOrder, hint: OrderModalHint) => void;
  export let onDelete: (orderId: string) => void;
  export let onToggleVisible: (order: WfmOrder) => void;
  export let onCloseOne: (order: WfmOrder) => void;
  /** A warframe.market write to this order is in flight; its other writes stay disabled. */
  export let busy = false;
  export let onInlineSave: (
    order: WfmOrder,
    updates: { platinum: number; quantity: number },
  ) => Promise<boolean>;
  export let inventoryMatch: ListingInventoryMatch | null = null;

  let draftPlatinum = 0;
  let draftQuantity = 0;
  let syncedPlatinum: number | undefined;
  let syncedQuantity: number | undefined;
  let variantPrices: { wts: number | null; wtb: number | null } | null = null;
  let variantRequest = 0;

  $: modVariant = WFM_MOD_VARIANTS.some((variant) => variant === order.subtype);
  $: void loadVariantPrices(order.itemUrlName, order.modRank, modVariant ? order.subtype : null);

  async function loadVariantPrices(
    slug: string | null,
    rank: number | null,
    subtype: string | null | undefined,
  ): Promise<void> {
    const token = ++variantRequest;
    variantPrices = null;
    if (!slug || !subtype) return;
    try {
      const result = await fetchItemOrderBookBySlug(slug, {
        rank,
        subtype,
        priority: "background",
      });
      if (token !== variantRequest || result.status !== "ok") return;
      variantPrices = {
        wts: bestOrderPrice(result.data.sell, "sell", true),
        wtb: bestOrderPrice(result.data.buy, "buy", true),
      };
    } catch {
      // Unavailable variant prices stay blank instead of falling back to regular.
    }
  }

  onDestroy(() => {
    variantRequest += 1;
  });

  $: syncDrafts(order.platinum, order.quantity);
  $: dirty = draftPlatinum !== order.platinum || draftQuantity !== order.quantity;

  function syncDrafts(platinum: number, quantity: number): void {
    if (platinum !== syncedPlatinum) {
      syncedPlatinum = platinum;
      draftPlatinum = platinum;
    }
    if (quantity !== syncedQuantity) {
      syncedQuantity = quantity;
      draftQuantity = quantity;
    }
  }

  // A close patches order.quantity, which resets the quantity draft above, so Apply
  // never sends the stock from before the close.
  function applyInline(): void {
    if (!dirty || busy) return;
    void onInlineSave(order, { platinum: draftPlatinum, quantity: draftQuantity });
  }

  $: visibleTitle = $tr(order.visible ? "market.visibleOnWfm" : "market.hiddenOnWfm");
  $: closeOneLabel =
    order.orderType === "buy" ? $tr("market.orderBought") : $tr("market.orderSold");
  $: tradeSize = normalizePerTrade(order.perTrade);
  $: closeOneTitle =
    tradeSize > 1
      ? $tr(
          order.orderType === "buy" ? "market.orderBoughtTradeTitle" : "market.orderSoldTradeTitle",
          { count: tradeSize },
        )
      : $tr(order.orderType === "buy" ? "market.orderBoughtTitle" : "market.orderSoldTitle");
  $: ownedCount = item?.amount ?? 0;
  $: warning = listingWarning(inventoryMatch, order.modRank, $tr);
  $: isRankedListing = item
    ? isRankedGroup(item.inventoryGroup) && item.maxRank > 0
    : order.modRank != null;
  $: rankCap = item?.maxRank && item.maxRank > 0 ? Math.floor(item.maxRank) : 0;
  $: listedRank = order.modRank != null ? Math.max(0, Math.floor(order.modRank)) : null;
  $: summaryRank = modVariant
    ? listedRank
    : isRankedListing && listedRank != null
      ? listedRank === rankCap
        ? rankCap
        : 0
      : null;
  $: summaryWts =
    summaryRank === rankCap && summaryRank !== 0
      ? (item?.wtsRmax ?? null)
      : summaryRank === 0
        ? (item?.wtsR0 ?? null)
        : null;
  $: summaryWtb =
    summaryRank === rankCap && summaryRank !== 0
      ? (item?.wtbRmax ?? null)
      : summaryRank === 0
        ? (item?.wtbR0 ?? null)
        : null;
  $: medianLabel = !modVariant && item?.platinum != null ? `${item.platinum}p` : "-";
  $: wts = modVariant ? variantPrices?.wts : summaryWts;
  $: wtb = modVariant ? variantPrices?.wtb : summaryWtb;
  $: wtsLabel = wts != null ? `${wts}p` : "-";
  $: wtbLabel = wtb != null ? `${wtb}p` : "-";

  function handleCheckbox(event: Event): void {
    onSelectChange(order.id, (event.currentTarget as HTMLInputElement).checked);
  }

  function editOrder(): void {
    onEdit(order, {
      wts: wtsLabel,
      wtb: wtbLabel,
      median: medianLabel === "-" ? "-" : `~${medianLabel}`,
    });
  }
</script>

<!-- Keyboard users open the panel from the name button, whose click bubbles up here. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_interactive_supports_focus -->
<div
  class="order-row"
  class:order-row-hidden={!order.visible}
  role="row"
  on:click={() => onOpen(order)}
>
  <span role="cell" class="order-check">
    <input
      type="checkbox"
      checked={selected}
      title={$tr("market.selectForBulk")}
      on:click|stopPropagation
      on:change={handleCheckbox}
    />
  </span>

  <div role="cell" class="order-item">
    <MarketThumb src={order.itemThumb} class="order-thumb h-[2.6rem] w-[2.6rem]" />
    <div class="grid min-w-0 gap-0.5">
      <button type="button" class="order-name" title={order.itemName}>{order.itemName}</button>
      <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        {#if order.subtype}
          <span class="order-chip" data-order-subtype-chip>
            {order.subtype === "regular"
              ? $tr("orderModal.regular")
              : order.subtype.charAt(0).toUpperCase() + order.subtype.slice(1)}
          </span>
        {/if}
        {#if order.modRank != null}
          <span class="order-chip">R{order.modRank}</span>
        {/if}
        <span class="whitespace-nowrap text-[0.78rem] text-text-secondary"
          >{$tr("market.ownedCount", { count: ownedCount })}</span
        >
        {#if warning}
          <span
            class="text-[0.78rem] font-medium text-danger"
            data-order-warning
            title={warning.title}>{warning.label}</span
          >
        {/if}
      </div>
    </div>
  </div>

  <div role="cell" class="order-price" title={$tr("common.pricePlatinum")}>
    <img src={PLATINUM_ICON_URL} alt="" class="h-[1.1rem] w-[1.1rem] shrink-0 object-contain" />
    <OrderStepper
      value={draftPlatinum}
      min={1}
      max={99999}
      label={$tr("market.price")}
      accent
      onChange={(next) => (draftPlatinum = next)}
    />
  </div>

  <div role="cell" class="order-quantity" title={$tr("common.listedQuantity")}>
    <OrderStepper
      value={draftQuantity}
      min={1}
      max={999}
      label={$tr("market.quantity")}
      onChange={(next) => (draftQuantity = next)}
    />
  </div>

  <div role="cell" class="order-market">
    <MarketOrderSummary
      {modVariant}
      {isRankedListing}
      {summaryRank}
      {wtsLabel}
      {wtbLabel}
      {medianLabel}
    />
  </div>

  <div role="cell" class="order-actions" data-order-actions>
    <button
      type="button"
      class="order-button order-button-icon {order.visible ? 'btn-success' : 'order-button-off'}"
      title={visibleTitle}
      aria-label={visibleTitle}
      data-order-visible={order.visible}
      disabled={busy}
      on:click|stopPropagation={() => onToggleVisible(order)}
      ><MarketIcon name={order.visible ? "eye" : "eyeOff"} /></button
    >
    <!-- Sold acts on the saved listing, so an unapplied edit offers Apply in its place. -->
    {#if dirty}
      <button
        type="button"
        class="order-button order-button-main btn-success"
        title={$tr("market.applyNewPriceQty")}
        aria-label={$tr("market.applyChanges")}
        disabled={busy}
        on:click|stopPropagation={applyInline}>{$tr("common.apply")}</button
      >
    {:else}
      <button
        type="button"
        class="order-button order-button-main btn-secondary"
        title={closeOneTitle}
        data-order-close-one={order.id}
        disabled={busy || order.quantity < tradeSize}
        on:click|stopPropagation={() => onCloseOne(order)}>{closeOneLabel}</button
      >
    {/if}
    <button
      type="button"
      class="order-button order-button-icon btn-secondary"
      title={$tr("market.edit")}
      aria-label={$tr("market.edit")}
      data-order-edit={order.id}
      disabled={busy}
      on:click|stopPropagation={editOrder}><MarketIcon name="edit" /></button
    >
    <button
      type="button"
      class="order-button order-button-icon btn-secondary order-button-delete"
      title={$tr("common.delete")}
      aria-label={$tr("common.delete")}
      disabled={busy}
      on:click|stopPropagation={() => onDelete(order.id)}><MarketIcon name="delete" /></button
    >
  </div>
</div>

<style>
  .order-row {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    align-items: center;
    border-top: 1px solid var(--border-subtle);
    padding: 0.55rem 0.8rem;
    cursor: pointer;
    transition: background-color 0.12s;
  }
  .order-row:hover {
    background: var(--bg-raised);
  }
  .order-row-hidden {
    background: var(--bg-base);
  }
  .order-row-hidden .order-name {
    color: var(--text-secondary);
  }
  .order-row-hidden :global(.order-thumb) {
    filter: grayscale(1);
    opacity: 0.45;
  }

  .order-check {
    display: flex;
  }
  .order-check input:not(:checked) {
    border-color: var(--text-muted);
  }
  .order-item {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 0.65rem;
  }
  .order-name {
    min-width: 0;
    border: 0;
    background: none;
    padding: 0;
    color: var(--text-primary);
    font-family: var(--font-display);
    font-size: 0.9rem;
    font-weight: 700;
    line-height: 1.15;
    overflow-wrap: anywhere;
    text-align: left;
    cursor: pointer;
  }
  .order-chip {
    border-radius: var(--radius-sm);
    background: var(--accent-glow);
    padding: 0.04rem 0.4rem;
    color: var(--accent-bright);
    font-family: var(--font-display);
    font-size: 0.78rem;
    font-weight: 700;
  }
  .order-price,
  .order-actions {
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }

  .order-button {
    height: 1.95rem;
    flex: none;
    padding: 0 0.65rem;
    font-size: 0.8rem;
    white-space: nowrap;
  }
  .order-button.btn-secondary {
    color: var(--text-primary);
  }
  .order-button-icon {
    width: 1.95rem;
    padding: 0;
  }
  .order-button-main {
    min-width: 4.8rem;
  }
  .order-button-off {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px dashed var(--text-muted);
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--text-secondary);
    cursor: pointer;
  }
  .order-button-off:hover {
    border-color: var(--text-primary);
    color: var(--text-primary);
  }
  .order-button-off:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }
  .order-button.order-button-delete {
    color: var(--danger);
  }
  .order-button-delete:hover {
    border-color: var(--danger);
  }

  @container market-orders (max-width: 47rem) {
    .order-row {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem 0.75rem;
    }
    .order-row:first-of-type {
      border-top: 0;
    }
    .order-item {
      flex: 1 1 10.5rem;
    }
    .order-market {
      order: 1;
    }
    /* Ends the first line, so the controls always start the second one. */
    .order-row::after {
      order: 2;
      flex-basis: 100%;
      content: "";
    }
    .order-price,
    .order-quantity,
    .order-actions {
      order: 3;
    }
    .order-actions {
      margin-left: auto;
    }
  }
</style>
