<script lang="ts">
  import { formatRivenListingStatValue } from "../../../renderer/riven-similarity.js";
  import { localizeRivenStatName } from "../../../renderer/riven-stat-labels.js";
  import { PLATINUM_ICON_URL, RIVEN_TEMPLATE_URL } from "../../lib/assetUrls.js";
  import { attributeKeyword, contractTitle } from "../../lib/marketContract.js";
  import { listingWarning, type ListingInventoryMatch } from "../../lib/marketListing.js";
  import { attrGradeColor, gradeColor } from "../../lib/rivenGradeColors.js";
  import { RIVEN_ATTR_GRADE_KEYS } from "../../lib/rivenLabels.js";
  import { tr, type MessageKey } from "../../lib/i18n.js";
  import RivenPolarityIcon from "../RivenPolarityIcon.svelte";
  import MarketIcon from "./MarketIcon.svelte";
  import MarketThumb from "./MarketThumb.svelte";
  import type { RivenContractGrade } from "../../types/ipc.js";
  import type { WfmContract, WfmContractAttribute } from "../../types/market.js";

  interface Props {
    contract: WfmContract;
    grade?: RivenContractGrade | null | undefined;
    inventoryMatch?: ListingInventoryMatch | null;
    busy?: boolean;
    onEdit: (contract: WfmContract) => void;
    onOpen: (contract: WfmContract) => void;
    onRemove: (contract: WfmContract) => void;
    onToggleVisible: (contract: WfmContract) => void;
  }

  let {
    contract,
    grade = undefined,
    inventoryMatch = null,
    busy = false,
    onEdit,
    onOpen,
    onRemove,
    onToggleVisible,
  }: Props = $props();

  interface StatRow {
    label: string;
    value: string;
    positive: boolean;
  }

  function statRow(attribute: WfmContractAttribute): StatRow | null {
    const name = attributeKeyword(attribute);
    if (!name) return null;
    // Number(null) and Number("") are 0, which would show a roll nobody listed.
    const value = attribute.value == null || attribute.value === "" ? NaN : Number(attribute.value);
    const known = Number.isFinite(value);
    return {
      label: localizeRivenStatName(name, $tr),
      value: known ? formatRivenListingStatValue({ name, value }, 1) : "?",
      positive: attribute.positive ?? (known ? value >= 0 : true),
    };
  }

  const saleTypeKey = $derived.by((): MessageKey => {
    if (contract.isDirectSell) return "rivens.detail.directSale";
    if (contract.buyoutPlatinum != null && contract.buyoutPlatinum > 0) return "common.auction";
    return "market.badge.listing";
  });
  const title = $derived(contractTitle(contract));
  const stats = $derived(
    (contract.stats ?? []).map(statRow).filter((row): row is StatRow => row !== null),
  );
  const warning = $derived(listingWarning(inventoryMatch, contract.modRank, $tr));
  const attrGrade = $derived(grade?.attributeGrade ?? "?");
  const attrGradeKey = $derived(RIVEN_ATTR_GRADE_KEYS[attrGrade]);
</script>

<!-- Keyboard users open the listing from the name button, whose click bubbles up here. -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<article
  class="contract-card"
  class:contract-card-hidden={!contract.visible}
  data-contract-card={contract.id}
  onclick={() => onEdit(contract)}
>
  <header class="flex items-center gap-2.5 px-3 py-2.5">
    <MarketThumb
      src={contract.itemThumb}
      fallback={RIVEN_TEMPLATE_URL}
      class="contract-thumb h-[3.1rem] w-[3.1rem]"
    />
    <div class="grid min-w-0 flex-1 gap-1">
      <button type="button" class="contract-name" title={contract.itemName}
        >{title.suffix ? `${title.weapon} ` : title.weapon}{#if title.suffix}<span
            class="font-medium text-text-secondary">{title.suffix}</span
          >{/if}</button
      >
      <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[0.78rem] text-text-secondary">
        {#if contract.modRank != null}
          <span class="contract-chip">R{contract.modRank}</span>
        {/if}
        {#if contract.masteryLevel != null}
          <span class="whitespace-nowrap">{$tr("rivens.mr", { level: contract.masteryLevel })}</span
          >
        {/if}
        <RivenPolarityIcon
          polarity={contract.polarity}
          size={15}
          className="object-contain [filter:drop-shadow(0_0_5px_rgba(146,104,255,0.65))]"
        />
        {#if contract.rerolls != null}
          <span class="whitespace-nowrap"
            >{$tr("rivens.detail.rerolls", { count: contract.rerolls })}</span
          >
        {/if}
      </div>
    </div>
    {#if grade !== undefined}
      <div
        class="flex min-w-[3.4rem] shrink-0 flex-col items-center gap-1"
        data-contract-grade={contract.id}
      >
        {#if grade?.overallGrade}
          <span
            class="font-display text-[1.7rem] font-bold leading-none"
            style="color: {gradeColor(grade.overallGrade)}"
            data-riven-grade={grade.overallGrade}>{grade.overallGrade}</span
          >
        {/if}
        {#if attrGradeKey}
          <span
            class="text-[0.75rem] font-medium leading-none"
            style="color: {attrGradeColor(attrGrade)}"
            title={$tr("rivens.sort.attributeGrade")}
            data-riven-attr-grade={attrGrade}>{$tr(attrGradeKey)}</span
          >
        {:else}
          <span
            class="text-[0.75rem] font-medium leading-none text-text-muted"
            title={$tr("rivens.detail.noGoodRollData")}
            data-riven-attr-grade="?">{$tr("rivens.grade.unrated")}</span
          >
        {/if}
      </div>
    {/if}
  </header>

  <div class="flex flex-1 items-center gap-3 border-t border-border-subtle px-3 py-2.5">
    <div class="grid min-w-0 flex-1 gap-0.5">
      {#each stats as stat, index (index)}
        <div class="flex min-w-0 items-baseline gap-2.5" data-contract-stat>
          <strong
            class="w-[4.2rem] shrink-0 text-right font-display text-[1.05rem] font-bold leading-tight tabular-nums {stat.positive
              ? 'text-success'
              : 'text-danger'}">{stat.value}</strong
          >
          <span class="min-w-0 text-[0.85rem] text-text-primary">{stat.label}</span>
        </div>
      {/each}
      {#if warning}
        <span
          class="mt-1 text-[0.78rem] font-medium text-danger"
          data-contract-warning
          title={warning.title}>{warning.label}</span
        >
      {/if}
    </div>
    <div class="grid shrink-0 justify-items-end gap-0.5">
      <span class="flex items-center gap-2" title={$tr("common.platinum")}>
        <img src={PLATINUM_ICON_URL} alt="" class="h-[1.3rem] w-[1.3rem] object-contain" />
        <span class="font-display text-[1.6rem] font-bold leading-none text-accent-bright"
          >{contract.platinum}</span
        >
      </span>
      <span class="text-[0.78rem] text-text-secondary">{$tr(saleTypeKey)}</span>
    </div>
  </div>

  <footer class="contract-actions">
    <button
      type="button"
      class="contract-button flex-1 {contract.visible ? 'btn-success' : 'contract-button-off'}"
      title={$tr(contract.visible ? "market.visibleOnWfm" : "market.hiddenOnWfm")}
      disabled={busy}
      data-contract-visible={contract.visible}
      onclick={(event) => {
        event.stopPropagation();
        onToggleVisible(contract);
      }}
      ><MarketIcon name={contract.visible ? "eye" : "eyeOff"} />{$tr(
        contract.visible ? "market.visible" : "common.invisible",
      )}</button
    >
    <button
      type="button"
      class="contract-button btn-secondary"
      onclick={(event) => {
        event.stopPropagation();
        onEdit(contract);
      }}><MarketIcon name="edit" />{$tr("market.edit")}</button
    >
    <button
      type="button"
      class="contract-button btn-secondary"
      title={$tr("common.openOnWarframeMarket")}
      onclick={(event) => {
        event.stopPropagation();
        onOpen(contract);
      }}><MarketIcon name="external" />{$tr("market.open")}</button
    >
    <button
      type="button"
      class="contract-button contract-button-delete btn-secondary"
      title={$tr("market.riven.removeListing")}
      aria-label={$tr("market.riven.removeListing")}
      disabled={busy}
      data-contract-remove
      onclick={(event) => {
        event.stopPropagation();
        onRemove(contract);
      }}><MarketIcon name="delete" /></button
    >
  </footer>
</article>

<style>
  .contract-card {
    display: flex;
    min-width: 0;
    flex-direction: column;
    overflow: hidden;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-xl);
    background: var(--ui-panel-bg);
    box-shadow: var(--ui-panel-shadow);
    cursor: pointer;
    transition: border-color 0.12s;
  }
  .contract-card:hover {
    border-color: var(--accent-dim);
  }
  .contract-card-hidden {
    border-style: dashed;
    border-color: color-mix(in oklab, var(--text-muted) 55%, transparent);
    background: var(--bg-base);
  }
  .contract-card-hidden .contract-name {
    color: var(--text-secondary);
  }
  .contract-card-hidden :global(.contract-thumb) {
    filter: grayscale(1);
    opacity: 0.45;
  }

  .contract-name {
    min-width: 0;
    border: 0;
    background: none;
    padding: 0;
    color: var(--text-primary);
    font-family: var(--font-display);
    font-size: 1.1rem;
    font-weight: 700;
    line-height: 1.15;
    overflow-wrap: anywhere;
    text-align: left;
    cursor: pointer;
  }
  .contract-chip {
    border-radius: var(--radius-sm);
    background: var(--accent-glow);
    padding: 0.04rem 0.4rem;
    color: var(--accent-bright);
    font-family: var(--font-display);
    font-weight: 700;
  }

  .contract-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    border-top: 1px solid var(--border-subtle);
    background: color-mix(in oklab, var(--bg-base) 55%, transparent);
    padding: 0.55rem 0.65rem;
  }
  .contract-button {
    height: 1.95rem;
    gap: 0.4rem;
    padding: 0 0.65rem;
    font-size: 0.8rem;
    white-space: nowrap;
  }
  .contract-button.btn-secondary {
    color: var(--text-primary);
  }
  .contract-button-off {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px dashed var(--text-muted);
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--text-secondary);
    font-family: var(--font-display);
    font-weight: 600;
    letter-spacing: 0.03em;
    cursor: pointer;
  }
  .contract-button-off:hover {
    border-color: var(--text-primary);
    color: var(--text-primary);
  }
  .contract-button-off:disabled {
    cursor: not-allowed;
    opacity: 0.45;
  }
  .contract-button.contract-button-delete {
    color: var(--danger);
  }
  .contract-button-delete:hover {
    border-color: var(--danger);
  }
</style>
