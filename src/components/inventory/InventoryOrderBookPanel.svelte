<script lang="ts">
  import { itemLabel } from "../../lib/itemLabel.js";
  import { onDestroy } from "svelte";

  import { tr, type MessageKey, type Translator } from "../../lib/i18n.js";
  import ItemImage from "../ItemImage.svelte";
  import InventoryOrderBookRow from "./InventoryOrderBookRow.svelte";
  import MarketIcon from "../market/MarketIcon.svelte";
  import MarketStatsModal from "../market/MarketStatsModal.svelte";
  import { activeItem } from "../../stores/modals.js";
  import { itemDb, componentOwnership } from "../../stores/data.js";
  import { buildParsedItemFromDb } from "../../lib/parsedItemFromDb.js";
  import { invoke, send } from "../../lib/ipc.js";
  import { isIpcError as isLookupError } from "../../lib/ipcGuards.js";
  import { useInterval } from "../../lib/timers.js";
  import { PLATINUM_ICON_URL } from "../../lib/assetUrls.js";
  import { ownOrderFor, ownStanding, rivalEntries } from "../../lib/market/ownListing.js";
  import { updateMarketOrder } from "../../lib/marketOrderUpdate.js";
  import {
    busyOrderIds,
    marketOrders,
    marketSession,
    orderModalState,
  } from "../../stores/market.js";
  import {
    clearOrderBookCache,
    fetchItemOrderBookBySlug,
    type ItemOrderBook,
    type OrderBookEntry,
  } from "../../lib/wfm/orderBook.js";
  import type { InventoryViewItem } from "../../lib/inventoryMarket.js";
  import type { WfmLookupItem, OrderType } from "../../types/market.js";
  import { normalizeRankFilter, resolveRankedMaxRank } from "../../../config/shared/numeric.js";
  import { isRankedMarketItem } from "../../../config/shared/wfmExclusions.js";
  import { formatUnitPlatinum, isActiveOrderStatus } from "../../../config/shared/wfmOrders.js";
  import { ayatanSculptureBySlug } from "../../../config/shared/ayatanEndo.js";
  import { ayatanOrderWhisper } from "../../lib/wfm/ayatanListings.js";

  export let item: InventoryViewItem | null = null;
  export let onClose: (() => void) | null = null;
  /** The side a newly selected item opens on. */
  export let initialSide: OrderType = "sell";

  let statsSlug: string | null = null;
  let statsTitle = "";

  type SideSort = "best" | "price_low" | "price_high" | "quantity_high" | "name_asc";

  const SELL_SORT_OPTIONS: Array<{ value: SideSort; labelKey: MessageKey }> = [
    { value: "best", labelKey: "orderbook.sort.bestPrice" },
    { value: "price_high", labelKey: "orderbook.sort.priceHighToLow" },
    { value: "quantity_high", labelKey: "orderbook.sort.quantityHighToLow" },
    { value: "name_asc", labelKey: "orderbook.sort.nameAsc" },
  ];

  const BUY_SORT_OPTIONS: Array<{ value: SideSort; labelKey: MessageKey }> = [
    { value: "best", labelKey: "orderbook.sort.bestOffer" },
    { value: "price_low", labelKey: "orderbook.sort.priceLowToHigh" },
    { value: "quantity_high", labelKey: "orderbook.sort.quantityHighToLow" },
    { value: "name_asc", labelKey: "orderbook.sort.nameAsc" },
  ];

  const AUTO_REFRESH_MS = 45_000;
  const FEEDBACK_TTL_MS = 2_500;
  const DISPLAY_ROWS_PER_SIDE = 20;

  let currentSlug: string | null = null;
  let currentRankFilter: number | null = null;
  let currentSubtype: string | null = null;
  let orderBook: ItemOrderBook | null = null;
  let loading = false;
  let errorMessage = "";
  let feedbackMessage = "";
  let noData = false;
  let requestToken = 0;
  let autoRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  let feedbackTimer: ReturnType<typeof setTimeout> | null = null;
  let stopAgeTick: (() => void) | null = null;
  let nowTimestamp = Date.now();
  let onlineIngameOnly = true;
  let sellSort: SideSort = "best";
  let buySort: SideSort = "best";
  let selectedRank = 0;
  let side: OrderType = initialSide;

  const didItemKeyChange = (() => {
    let previous = "";
    return (next: string): boolean => {
      if (next === previous) return false;
      previous = next;
      return true;
    };
  })();

  const didRequestKeyChange = (() => {
    let previous: string | null = null;
    return (next: string | null): boolean => {
      if (next === previous) return false;
      previous = next;
      return true;
    };
  })();

  $: panelDbEntry = item ? ($itemDb || {})[item.internalName] : null;
  $: parentUniqueName = panelDbEntry?.isBuildComponent ? panelDbEntry.componentOf || null : null;
  $: parentEntry = parentUniqueName ? ($itemDb || {})[parentUniqueName] || null : null;

  function openParentItem(): void {
    if (!parentUniqueName || !parentEntry) return;
    activeItem.set(buildParsedItemFromDb(parentUniqueName, parentEntry, $componentOwnership));
  }

  $: isRankedListingItem = isRankedMarketItem(item?.inventoryGroup, item?.name, item?.marketSlug);
  $: itemRankValue = normalizeRankFilter(item?.rank);
  $: itemMaxRankValue = normalizeRankFilter(item?.maxRank);
  $: maxSelectableRank = isRankedListingItem
    ? Math.max(0, itemMaxRankValue ?? resolveRankedMaxRank(item?.inventoryGroup))
    : 0;
  $: rankOptions = isRankedListingItem
    ? Array.from({ length: Math.max(1, maxSelectableRank + 1) }, (_, idx) => idx)
    : [];

  $: itemKey = item
    ? `${item.internalName}:${item.rank}:${item.maxRank}:${item.inventoryGroup}`
    : "";
  $: if (didItemKeyChange(itemKey)) {
    side = initialSide;
    if (isRankedListingItem && item) {
      const defaultRank = itemRankValue ?? 0;
      selectedRank = Math.max(0, Math.min(defaultRank, maxSelectableRank));
    } else {
      selectedRank = 0;
    }
  }

  $: {
    const normalized = normalizeRankFilter(selectedRank);
    const bounded = Math.max(0, Math.min(normalized ?? 0, maxSelectableRank));
    if (bounded !== selectedRank) {
      selectedRank = bounded;
    }
  }

  $: requestRank = isRankedListingItem ? (normalizeRankFilter(selectedRank) ?? 0) : null;

  // The user's own listings are not rivals; their order gets its own row instead.
  $: ownUserName = $marketSession.userName;
  $: sellBook = rivalEntries(orderBook?.sell ?? [], ownUserName);
  $: buyBook = rivalEntries(orderBook?.buy ?? [], ownUserName);
  $: sellEntries = filterStatus(sellBook, onlineIngameOnly);
  $: buyEntries = filterStatus(buyBook, onlineIngameOnly);
  $: bestSell =
    sellEntries.length > 0 ? Math.min(...sellEntries.map((entry) => entry.unitPlatinum)) : null;
  $: bestBuy =
    buyEntries.length > 0 ? Math.max(...buyEntries.map((entry) => entry.unitPlatinum)) : null;
  $: sideTabs = [
    {
      key: "sell" as const,
      labelKey: "browse.sellers" as const,
      best: bestSell,
      count: sellEntries.length,
    },
    {
      key: "buy" as const,
      labelKey: "browse.buyers" as const,
      best: bestBuy,
      count: buyEntries.length,
    },
  ];
  $: entries = side === "sell" ? sellEntries : buyEntries;
  $: hiddenCount = (side === "sell" ? sellBook : buyBook).length - entries.length;
  $: sortMode = side === "sell" ? sellSort : buySort;
  $: rows = sortEntries(entries, side, sortMode).slice(0, DISPLAY_ROWS_PER_SIDE);

  $: slug = item?.marketSlug || null;
  $: sculpture = ayatanSculptureBySlug(slug);
  $: itemSubtype = item?.subtype ?? null;
  $: ownOrder = ownOrderFor($marketOrders[side], {
    slug,
    rank: requestRank,
    subtype: itemSubtype,
  });
  $: standing = ownOrder ? ownStanding(ownOrder, side, entries) : null;
  $: ownOrderBusy = ownOrder != null && $busyOrderIds.has(ownOrder.id);
  $: priceActions = priceActionsFor(standing);
  // Only the price order has a place to put it in; other sorts list it first.
  $: ownRowIndex = standing && sortMode === "best" ? Math.min(standing.better, rows.length) : 0;
  $: requestKey = slug
    ? `${slug}|${requestRank == null ? "all" : `r${requestRank}`}|${itemSubtype ?? "all"}`
    : null;
  $: if (didRequestKeyChange(requestKey)) {
    currentSlug = slug;
    currentRankFilter = requestRank;
    currentSubtype = itemSubtype;
    resetAutoRefresh(null, null);
    void load(currentSlug, currentRankFilter, currentSubtype);
  }

  onDestroy(() => {
    if (autoRefreshTimer) clearTimeout(autoRefreshTimer);
    if (feedbackTimer) clearTimeout(feedbackTimer);
    stopAgeTick?.();
  });

  function setAgeTick(enabled: boolean): void {
    stopAgeTick?.();
    stopAgeTick = null;
    if (!enabled) return;
    stopAgeTick = useInterval(() => {
      nowTimestamp = Date.now();
    }, 1_000);
  }

  function resetAutoRefresh(nextSlug: string | null, nextRank: number | null): void {
    if (autoRefreshTimer) {
      clearTimeout(autoRefreshTimer);
      autoRefreshTimer = null;
    }
    if (!nextSlug) return;
    autoRefreshTimer = setTimeout(() => {
      if (nextSlug !== currentSlug) return;
      if (nextRank !== currentRankFilter) return;
      clearOrderBookCache(nextSlug, nextRank, currentSubtype);
      void load(nextSlug, nextRank, currentSubtype);
    }, AUTO_REFRESH_MS);
  }

  async function load(
    slugToLoad: string | null,
    rankToLoad: number | null,
    subtypeToLoad: string | null = null,
  ): Promise<void> {
    const token = ++requestToken;

    orderBook = null;
    errorMessage = "";
    noData = false;

    if (!slugToLoad) {
      loading = false;
      setAgeTick(false);
      return;
    }

    loading = true;

    let result = await fetchItemOrderBookBySlug(slugToLoad, {
      rank: rankToLoad,
      subtype: subtypeToLoad,
    });
    if (result.status === "error") {
      clearOrderBookCache(slugToLoad, rankToLoad, subtypeToLoad);
      result = await fetchItemOrderBookBySlug(slugToLoad, {
        rank: rankToLoad,
        subtype: subtypeToLoad,
      });
    }
    if (token !== requestToken) return;

    loading = false;
    if (result.status === "ok") {
      orderBook = result.data;
      nowTimestamp = Date.now();
      setAgeTick(true);
      resetAutoRefresh(slugToLoad, rankToLoad);
      return;
    }
    if (result.status === "not_found") {
      setAgeTick(false);
      noData = true;
      resetAutoRefresh(slugToLoad, rankToLoad);
      return;
    }
    setAgeTick(false);
    resetAutoRefresh(slugToLoad, rankToLoad);
    errorMessage = $tr("common.failedToLoadListingsTryAgain");
  }

  function setFeedback(message: string): void {
    feedbackMessage = message;
    if (feedbackTimer) {
      clearTimeout(feedbackTimer);
      feedbackTimer = null;
    }
    if (!message) return;
    feedbackTimer = setTimeout(() => {
      feedbackMessage = "";
      feedbackTimer = null;
    }, FEEDBACK_TTL_MS);
  }

  function refresh(): void {
    if (!currentSlug) return;
    clearOrderBookCache(currentSlug, currentRankFilter, currentSubtype);
    void load(currentSlug, currentRankFilter, currentSubtype);
  }

  function openOnWarframeMarket(): void {
    if (!currentSlug) return;
    send("open-external", `https://warframe.market/items/${currentSlug}`);
  }

  function openStats(): void {
    if (!currentSlug) return;
    statsSlug = currentSlug;
    statsTitle = item ? itemLabel(item) : currentSlug;
  }

  function closeStats(): void {
    statsSlug = null;
  }

  function filterStatus(entries: OrderBookEntry[], activeOnly: boolean): OrderBookEntry[] {
    if (!activeOnly) return [...entries];
    return entries.filter((entry) => isActiveOrderStatus(entry.status));
  }

  function compareBestSide(a: OrderBookEntry, b: OrderBookEntry, side: OrderType): number {
    if (a.unitPlatinum !== b.unitPlatinum) {
      return side === "sell" ? a.unitPlatinum - b.unitPlatinum : b.unitPlatinum - a.unitPlatinum;
    }
    if (a.quantity !== b.quantity) {
      return b.quantity - a.quantity;
    }
    return a.userName.localeCompare(b.userName);
  }

  function sortEntries(
    entries: OrderBookEntry[],
    side: OrderType,
    mode: SideSort,
  ): OrderBookEntry[] {
    const rows = [...entries];
    rows.sort((a, b) => {
      if (mode === "best") {
        return compareBestSide(a, b, side);
      }

      if (mode === "price_low") {
        if (a.unitPlatinum !== b.unitPlatinum) return a.unitPlatinum - b.unitPlatinum;
        return b.quantity - a.quantity;
      }

      if (mode === "price_high") {
        if (a.unitPlatinum !== b.unitPlatinum) return b.unitPlatinum - a.unitPlatinum;
        return b.quantity - a.quantity;
      }

      if (mode === "quantity_high") {
        if (a.quantity !== b.quantity) return b.quantity - a.quantity;
        return compareBestSide(a, b, side);
      }

      return a.userName.localeCompare(b.userName);
    });
    return rows;
  }

  function formatUpdatedLabel(
    t: Translator,
    timestamp: number | null | undefined,
    nowMs: number,
  ): string {
    if (!timestamp || timestamp <= 0) return t("common.updatedRecently");
    const ageSec = Math.max(0, Math.floor((nowMs - timestamp) / 1000));
    if (ageSec < 5) return t("common.updatedJustNow");
    if (ageSec < 60) return t("common.updatedSAgo", { sec: ageSec });
    const ageMin = Math.floor(ageSec / 60);
    if (ageMin < 60) return t("common.updatedMAgo", { min: ageMin });
    const ageHr = Math.floor(ageMin / 60);
    return t("common.updatedHAgo", { hr: ageHr });
  }

  function buildWhisper(entry: OrderBookEntry, side: OrderType): string {
    if (!item) return "";
    const rankSuffix = isRankedListingItem ? ` (Rank ${entry.rank ?? 0})` : "";
    return ayatanOrderWhisper($tr, side, entry, `${item.name}${rankSuffix}`, sculpture);
  }

  async function copyWhisper(entry: OrderBookEntry): Promise<boolean> {
    const message = buildWhisper(entry, side);
    if (!message) return false;

    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message);
        return true;
      }
      setFeedback($tr("common.clipboardUnavailableInThisEnvironment"));
    } catch {
      setFeedback($tr("common.failedToCopyWhisper"));
    }
    return false;
  }

  function priceActionsFor(
    current: typeof standing,
  ): Array<{ labelKey: MessageKey; price: number }> {
    const actions: Array<{ labelKey: MessageKey; price: number }> = [];
    if (current?.match != null) {
      actions.push({ labelKey: "orderbook.matchPrice", price: current.match });
    }
    if (current?.beat != null) {
      actions.push({ labelKey: "orderbook.beatPrice", price: current.beat });
    }
    return actions;
  }

  function listingPriceLabel(t: Translator, platinum: number, perTrade: number): string {
    return perTrade > 1 ? t("orderbook.perTrade", { platinum, count: perTrade }) : String(platinum);
  }

  async function setOwnPrice(platinum: number): Promise<void> {
    if (!ownOrder) return;
    const outcome = await updateMarketOrder(ownOrder, { platinum });
    if (outcome.status === "error") {
      setFeedback($tr("market.updateFailed", { error: outcome.error }));
    }
  }

  function setSort(event: Event): void {
    const next = (event.currentTarget as HTMLSelectElement).value as SideSort;
    if (side === "sell") sellSort = next;
    else buySort = next;
  }

  function openSellerProfile(entry: OrderBookEntry): void {
    send("open-external", `https://warframe.market/profile/${encodeURIComponent(entry.userName)}`);
  }

  function isLookupItem(value: unknown): value is WfmLookupItem {
    if (!value || typeof value !== "object") return false;
    const row = value as Record<string, unknown>;
    return (
      typeof row.id === "string" &&
      row.id.trim().length > 0 &&
      typeof row.item_name === "string" &&
      row.item_name.trim().length > 0 &&
      typeof row.url_name === "string" &&
      row.url_name.trim().length > 0
    );
  }

  async function openPostOrder(orderType: "sell" | "buy"): Promise<void> {
    if (!currentSlug) return;

    const session = await invoke("wfmGetSession");
    if (!session.loggedIn) {
      setFeedback($tr("orderbook.signInFirst"));
      return;
    }

    const lookup = await invoke("wfmLookupItemBySlug", currentSlug);
    if (isLookupError(lookup)) {
      setFeedback(lookup.error || $tr("orderbook.prepareOrderFailed"));
      return;
    }
    if (!isLookupItem(lookup)) {
      setFeedback($tr("orderbook.prepareOrderFailed"));
      return;
    }

    orderModalState.set({
      mode: "create",
      order: null,
      draft: {
        item: lookup,
        orderType,
        modRank: requestRank,
        maxRank: isRankedListingItem ? itemMaxRankValue : null,
        subtype: itemSubtype,
      },
    });
  }
</script>

<aside
  data-orderbook-panel
  aria-label={$tr("orderbook.title")}
  class="inventory-orderbook-panel sticky flex flex-col rounded-[var(--radius-xl)] border border-border-strong bg-bg-surface min-[1101px]:overflow-y-auto max-[1100px]:fixed max-[1100px]:right-2.5 max-[1100px]:top-[calc(var(--titlebar-height)+0.625rem)] max-[1100px]:bottom-[calc(var(--statusbar-height)+0.625rem)] max-[1100px]:z-40 max-[1100px]:w-[min(360px,calc(100vw-5rem))] max-[1100px]:overflow-y-auto"
>
  <header class="sticky top-0 z-10 grid gap-1.5 bg-bg-surface px-[0.78rem] pb-2 pt-3">
    <div class="flex items-start gap-3">
      {#if item}
        <div
          class="flex h-[3rem] w-[3rem] shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-lg)] bg-bg-deep"
        >
          <ItemImage
            src={item.displayImageUrl}
            alt=""
            auditKey={item.name}
            cls="max-h-full max-w-full"
          />
        </div>
        <div class="grid min-w-0 flex-1 gap-1">
          <h3
            class="m-0 font-display text-[1.15rem] font-bold leading-[1.1] text-text-primary [overflow-wrap:anywhere]"
          >
            {itemLabel(item)}
          </h3>
          <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            {#if isRankedListingItem && currentSlug}
              <select
                class="inventory-orderbook-select"
                aria-label={$tr("orderbook.rankView")}
                bind:value={selectedRank}
              >
                {#each rankOptions as rankOption (rankOption)}
                  <option value={rankOption}>{$tr("common.rank")} {rankOption}</option>
                {/each}
              </select>
            {/if}
            <span class="whitespace-nowrap text-[0.78rem] text-text-secondary"
              >{$tr("market.ownedCount", { count: item.amount })}</span
            >
            {#if parentEntry?.name}
              <button
                type="button"
                class="cursor-pointer border-0 bg-transparent p-0 text-left text-[0.78rem] text-accent hover:text-accent-bright hover:underline"
                title={$tr("common.open", { name: itemLabel(parentEntry) })}
                on:click={openParentItem}
              >
                {$tr("common.partOf", { name: itemLabel(parentEntry) })}
              </button>
            {/if}
          </div>
        </div>
      {:else}
        <h3 class="m-0 min-w-0 flex-1 font-display text-[0.95rem] font-bold text-text-primary">
          {$tr("orderbook.title")}
        </h3>
      {/if}
      {#if onClose}
        <button
          type="button"
          class="panel-tool -mr-1.5 -mt-1"
          data-orderbook-close
          aria-label={$tr("orderbook.closeListings")}
          title={$tr("common.close")}
          on:click={onClose}><MarketIcon name="close" /></button
        >
      {/if}
    </div>
    {#if currentSlug}
      <div class="flex items-center gap-0.5">
        <span class="min-w-0 flex-1 text-[0.78rem] text-text-secondary">
          {#if orderBook && !loading && !errorMessage && !noData}
            {formatUpdatedLabel($tr, orderBook.timestamp ?? null, nowTimestamp)}
          {/if}
        </span>
        <button
          type="button"
          class="panel-tool"
          title={$tr("common.refresh")}
          aria-label={$tr("common.refresh")}
          on:click={refresh}><MarketIcon name="refresh" /></button
        >
        <button
          type="button"
          class="panel-tool"
          data-orderbook-stats
          title={$tr("browse.tabStatistics")}
          aria-label={$tr("browse.tabStatistics")}
          on:click={openStats}><MarketIcon name="chart" /></button
        >
        <button
          type="button"
          class="panel-tool -mr-1.5"
          data-orderbook-wfm
          title={$tr("common.openOnWarframeMarket")}
          aria-label={$tr("common.openOnWarframeMarket")}
          on:click={openOnWarframeMarket}><MarketIcon name="external" /></button
        >
      </div>
    {/if}
    {#if feedbackMessage}
      <div class="inventory-orderbook-feedback" role="status">{feedbackMessage}</div>
    {/if}
  </header>

  {#if !item}
    <p class="panel-note">{$tr("orderbook.selectItemPrompt")}</p>
  {:else if !currentSlug}
    <p class="panel-note">{$tr("orderbook.noSlug")}</p>
  {:else if loading}
    <p class="panel-note">{$tr("common.loadingListings")}</p>
  {:else if errorMessage}
    <p class="panel-note panel-note-error">{errorMessage}</p>
  {:else if noData || !orderBook}
    <p class="panel-note">{$tr("orderbook.noActiveListings")}</p>
  {:else}
    <div
      class="grid grid-cols-2 gap-2 px-[0.78rem]"
      role="group"
      aria-label={$tr("orderbook.title")}
    >
      {#each sideTabs as tab (tab.key)}
        <button
          type="button"
          class="side-tab"
          aria-pressed={side === tab.key}
          data-orderbook-side={tab.key}
          on:click={() => (side = tab.key)}
        >
          <span class="flex w-full items-center justify-between gap-2">
            <span class="font-display text-[0.85rem] font-semibold">{$tr(tab.labelKey)}</span>
            <span class="text-[0.75rem] text-text-secondary">{tab.count}</span>
          </span>
          <span
            class="flex items-center gap-1.5 font-display text-[1.45rem] font-bold leading-none text-accent-bright"
            data-orderbook-best={tab.best != null ? formatUnitPlatinum(tab.best) : ""}
          >
            {#if tab.best != null}
              {formatUnitPlatinum(tab.best)}
              <img src={PLATINUM_ICON_URL} alt="" class="h-[1.1rem] w-[1.1rem] object-contain" />
            {:else}
              -
            {/if}
          </span>
        </button>
      {/each}
    </div>

    {#if ownOrder && standing}
      <div class="own-price" data-orderbook-own-price={ownOrder.platinum}>
        <div class="flex items-center justify-between gap-2.5">
          <span class="text-[0.85rem]">{$tr("orderbook.ownPrice")}</span>
          <span
            class="flex items-center gap-1.5 font-display text-[1.25rem] font-bold leading-none text-accent-bright"
            >{formatUnitPlatinum(standing.unitPlatinum)}
            <img
              src={PLATINUM_ICON_URL}
              alt=""
              class="h-[0.95rem] w-[0.95rem] object-contain"
            /></span
          >
        </div>
        <span class="text-[0.78rem] text-text-secondary" data-orderbook-own-standing>
          {#if standing.better === 0}
            {$tr("orderbook.ownBest")}
          {:else}
            {$tr(side === "sell" ? "orderbook.cheaperSellers" : "orderbook.higherBuyers", {
              count: standing.better,
            })}
          {/if}
        </span>
        {#if priceActions.length > 0}
          <div class="flex flex-wrap gap-2">
            {#each priceActions as action (action.labelKey)}
              <button
                type="button"
                class="own-price-action btn-secondary"
                data-orderbook-set-price={action.price}
                disabled={ownOrderBusy}
                on:click={() => void setOwnPrice(action.price)}
                >{$tr(action.labelKey, {
                  price: listingPriceLabel($tr, action.price, standing.perTrade),
                })}</button
              >
            {/each}
          </div>
        {/if}
      </div>
    {/if}

    <div class="flex items-center justify-between gap-2.5 px-[0.78rem] py-2.5">
      <label
        class="inline-flex cursor-pointer select-none items-center gap-2 text-[0.78rem] text-text-secondary"
      >
        <input type="checkbox" bind:checked={onlineIngameOnly} />
        <span>{$tr("common.onlineInGameOnly")}</span>
      </label>
      <select
        class="inventory-orderbook-select max-w-[8rem] flex-[1_1_5.5rem]"
        aria-label={$tr("common.sort")}
        value={sortMode}
        on:change={setSort}
      >
        {#each side === "sell" ? SELL_SORT_OPTIONS : BUY_SORT_OPTIONS as option (option.value)}
          <option value={option.value}>{$tr(option.labelKey)}</option>
        {/each}
      </select>
    </div>

    <div class="flex-1" data-orderbook-list={side}>
      {#each [...rows.slice(0, ownRowIndex), null, ...rows.slice(ownRowIndex)] as entry, index (entry ? `${side}:${entry.userName}:${entry.platinum}:${entry.quantity}:${index}` : "own")}
        {#if entry}
          <InventoryOrderBookRow
            {entry}
            {sculpture}
            {copyWhisper}
            openProfile={openSellerProfile}
          />
        {:else if ownOrder && standing}
          <div class="own-row" data-orderbook-own-row>
            <span class="min-w-0 flex-1">
              <span class="block font-display text-[0.9rem] font-bold text-accent-bright"
                >{$tr("orderbook.ownOrder")}</span
              >
              <span class="block leading-snug text-[0.75rem] text-text-secondary"
                >{#if !ownOrder.visible}{$tr("common.invisible")} ·
                {/if}×{ownOrder.quantity}</span
              >
            </span>
            <span
              class="flex shrink-0 items-center gap-1.5 font-display text-[1.15rem] font-bold leading-none text-accent-bright"
              >{formatUnitPlatinum(standing.unitPlatinum)}<img
                src={PLATINUM_ICON_URL}
                alt=""
                class="h-[0.95rem] w-[0.95rem] object-contain"
              /></span
            >
            <span class="own-place"
              >{$tr("orderbook.ownPlace", { place: standing.better + 1 })}</span
            >
          </div>
        {/if}
      {/each}
      {#if rows.length === 0}
        <p class="panel-note">
          {$tr(side === "sell" ? "orderbook.noSellOrders" : "orderbook.noBuyOrders")}
        </p>
      {/if}
      {#if hiddenCount > 0}
        <p class="panel-note" data-orderbook-hidden={hiddenCount}>
          {$tr("orderbook.offlineHidden", { count: hiddenCount })}
        </p>
      {/if}
    </div>

    {#if !ownOrder}
      <footer
        class="sticky bottom-0 border-t border-border-subtle bg-[color-mix(in_oklab,var(--bg-base)_55%,var(--bg-surface))] px-[0.78rem] py-2.5"
      >
        <button
          type="button"
          class="btn-primary h-[2.05rem] w-full !py-0 text-[0.85rem]"
          data-orderbook-post={side}
          on:click={() => void openPostOrder(side)}
          >{$tr(side === "sell" ? "orderbook.postSell" : "orderbook.postBuy")}</button
        >
      </footer>
    {/if}
  {/if}
</aside>

{#if statsSlug}
  <MarketStatsModal slug={statsSlug} title={statsTitle} onClose={closeStats} />
{/if}

<style>
  .inventory-orderbook-panel {
    container: orderbook / inline-size;
    --orderbook-pin-top: min(calc(var(--inventory-sticky-height, 0px) + 0.625rem), 45vh);
  }
  @media (min-width: 1101px) {
    .inventory-orderbook-panel {
      top: var(--orderbook-pin-top);
      max-height: calc(
        100vh - var(--titlebar-height) - var(--statusbar-height) - var(--orderbook-pin-top) -
          0.625rem
      );
    }
  }
  .inventory-orderbook-feedback {
    border: 1px solid color-mix(in oklab, var(--accent) 42%, transparent);
    border-radius: var(--radius-md);
    background: color-mix(in oklab, var(--accent) 14%, var(--bg-surface));
    padding: 0.38rem 0.45rem;
    color: var(--accent-bright);
    font-size: 0.78rem;
  }
  .inventory-orderbook-select {
    min-width: 0;
    height: 1.6rem;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-md);
    background: var(--ui-control-bg);
    padding: 0 0.45rem;
    color: var(--text-primary);
    font-size: 0.78rem;
  }
  .inventory-orderbook-select:focus {
    outline: none;
    border-color: var(--accent);
    box-shadow: 0 0 0 2px color-mix(in oklab, var(--accent) 30%, transparent);
  }
  .panel-tool {
    display: inline-flex;
    width: 1.8rem;
    height: 1.8rem;
    flex: none;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--text-secondary);
    cursor: pointer;
  }
  .panel-tool:hover {
    background: var(--bg-hover);
    color: var(--text-primary);
  }
  .panel-note {
    margin: 0;
    padding: 0.6rem 0.78rem;
    color: var(--text-secondary);
    font-size: 0.78rem;
  }
  .panel-note-error {
    color: var(--danger);
  }
  .side-tab {
    display: grid;
    min-width: 0;
    gap: 0.3rem;
    border: 1px solid var(--border-subtle);
    border-radius: var(--radius-lg);
    background: var(--bg-base);
    padding: 0.5rem 0.65rem;
    color: var(--text-secondary);
    text-align: left;
    cursor: pointer;
  }
  .side-tab:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }
  .side-tab[aria-pressed="true"] {
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 13%, var(--bg-base));
    color: var(--text-primary);
  }
  .own-price {
    display: grid;
    gap: 0.45rem;
    margin: 0.6rem 0.78rem 0;
    border-radius: var(--radius-lg);
    background: var(--bg-base);
    padding: 0.6rem 0.65rem;
  }
  .own-price-action {
    min-height: 1.85rem;
    flex: 1 1 6.5rem;
    padding: 0.17rem 0.5rem;
    color: var(--text-primary);
    font-size: 0.8rem;
  }
  .own-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    border-block: 1px solid var(--accent);
    background: color-mix(in srgb, var(--accent) 13%, var(--bg-base));
    padding: 0.45rem 0.78rem;
  }
  .own-place {
    min-width: 4.2rem;
    flex: none;
    color: var(--text-secondary);
    font-size: 0.78rem;
    text-align: center;
  }
</style>
