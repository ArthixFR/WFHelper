<script lang="ts">
  import { onDestroy } from "svelte";

  import { formatUnitPlatinum } from "../../../config/shared/wfmOrders.js";
  import type { AyatanSculpture } from "../../../config/shared/ayatanEndo.js";
  import { PLATINUM_ICON_URL } from "../../lib/assetUrls.js";
  import { locale, tr } from "../../lib/i18n.js";
  import { ayatanEndoInfo } from "../../lib/wfm/ayatanListings.js";
  import { sellerStatusLabelKey } from "../../lib/wfm/orderRows.js";
  import type { OrderBookEntry } from "../../lib/wfm/orderBook.js";
  import MarketIcon from "../market/MarketIcon.svelte";

  interface Props {
    entry: OrderBookEntry;
    sculpture?: AyatanSculpture | null;
    /** Resolves true once the whisper is on the clipboard. */
    copyWhisper: (entry: OrderBookEntry) => Promise<boolean>;
    openProfile: (entry: OrderBookEntry) => void;
  }

  let { entry, sculpture = null, copyWhisper, openProfile }: Props = $props();

  const COPIED_MS = 2_000;
  let copied = $state(false);
  let copiedTimer: ReturnType<typeof setTimeout> | null = null;

  const endoInfo = $derived(sculpture ? ayatanEndoInfo(sculpture, entry) : null);
  const statusLabel = $derived(
    $tr(entry.status === "ingame" ? "common.inGame" : sellerStatusLabelKey(entry.status)),
  );
  const whisperLabel = $derived($tr(copied ? "orderbook.whisperCopied" : "orderbook.whisper"));

  async function whisper(): Promise<void> {
    if (!(await copyWhisper(entry))) return;
    copied = true;
    if (copiedTimer) clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => (copied = false), COPIED_MS);
  }

  onDestroy(() => {
    if (copiedTimer) clearTimeout(copiedTimer);
  });
</script>

<div class="book-row" data-orderbook-row={entry.userName}>
  <span class="book-dot" data-status={entry.status ?? "unknown"} title={statusLabel}></span>
  <div class="grid min-w-0 flex-1">
    <button
      type="button"
      class="book-name"
      title="{entry.userName} - {$tr('orderbook.profile')}"
      onclick={() => openProfile(entry)}>{entry.userName}</button
    >
    <span class="text-[0.75rem] leading-snug text-text-secondary">
      {statusLabel} · ×{entry.quantity}
      {#if entry.perTrade > 1}
        <span
          class="block"
          data-orderbook-per-trade={entry.perTrade}
          title={$tr("orderbook.perTradeTitle", {
            platinum: entry.platinum,
            count: entry.perTrade,
          })}>{$tr("orderbook.perTrade", { count: entry.perTrade, platinum: entry.platinum })}</span
        >
      {/if}
      {#if endoInfo}
        <span
          class="block"
          data-orderbook-endo-per-plat={endoInfo.endoPerPlat}
          title={$tr("browse.endoValue", { endo: endoInfo.endo.toLocaleString($locale) })}
          >{$tr("orderbook.endoPerPlat", {
            value: endoInfo.endoPerPlat.toLocaleString($locale),
          })}</span
        >
      {/if}
    </span>
  </div>
  <span
    class="flex shrink-0 items-center gap-1.5 font-display text-[1.15rem] font-bold leading-none text-accent-bright"
    data-orderbook-unit-plat={formatUnitPlatinum(entry.unitPlatinum)}
    >{formatUnitPlatinum(entry.unitPlatinum)}<img
      src={PLATINUM_ICON_URL}
      alt=""
      class="h-[0.95rem] w-[0.95rem] object-contain"
    /></span
  >
  <button
    type="button"
    class="book-button {copied ? 'btn-success' : 'btn-secondary'}"
    title={whisperLabel}
    aria-label={whisperLabel}
    onclick={() => void whisper()}><MarketIcon name={copied ? "check" : "message"} /></button
  >
  <button
    type="button"
    class="book-button book-profile btn-secondary"
    title={$tr("orderbook.profile")}
    aria-label={$tr("orderbook.profile")}
    onclick={() => openProfile(entry)}><MarketIcon name="user" /></button
  >
</div>

<style>
  .book-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    border-top: 1px solid var(--border-subtle);
    padding: 0.45rem 0.78rem;
  }
  .book-row:hover {
    background: var(--bg-raised);
  }
  .book-dot {
    width: 0.5rem;
    height: 0.5rem;
    flex: none;
    border: 2px solid var(--text-muted);
    border-radius: 999px;
  }
  .book-dot[data-status="ingame"] {
    border-color: var(--success);
    background: var(--success);
  }
  .book-dot[data-status="online"] {
    border-color: var(--info);
    background: var(--info);
  }
  .book-name {
    justify-self: start;
    max-width: 100%;
    overflow: hidden;
    border: 0;
    background: none;
    padding: 0;
    color: var(--text-primary);
    font-size: 0.8rem;
    font-weight: 500;
    line-height: 1.3;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
  }
  .book-name:hover {
    color: var(--accent-bright);
    text-decoration: underline;
  }
  .book-button {
    width: 1.85rem;
    height: 1.85rem;
    flex: none;
    padding: 0;
  }
  .book-button.btn-secondary {
    color: var(--text-primary);
  }
  /* At a raised text size the name needs the room; it opens the profile as well. */
  @container orderbook (max-width: 16rem) {
    .book-profile {
      display: none;
    }
  }
</style>
