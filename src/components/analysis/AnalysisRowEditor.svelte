<script lang="ts">
  import { untrack } from "svelte";
  import ModalShell from "../ModalShell.svelte";
  import ThemedButton from "../ThemedButton.svelte";
  import ThemedInput from "../ThemedInput.svelte";
  import ThemedSelect from "../ThemedSelect.svelte";
  import { tr } from "../../lib/i18n.js";
  import { inputText, numOrUndef } from "../../lib/numberInput.js";
  import {
    itemKey,
    itemKeyBase,
    tradeItemLabel,
    tradeItemMaxRank,
  } from "../../lib/stats/tradeAnalytics.js";
  import type { AnalyticsItemLink } from "../../lib/stats/analyticsItemLink.js";
  import type { LedgerEventPatch } from "../../../config/shared/tradeLedgerTypes.js";
  import type { TradeEvent, TradeType, WfmItemsLookup } from "../../types/ipc.js";

  interface Props {
    event: TradeEvent;
    wfmItems: WfmItemsLookup;
    itemLink: AnalyticsItemLink;
    saving: boolean;
    error: string | null;
    onSave: (patch: LedgerEventPatch) => void;
    onClose: () => void;
  }

  let { event, wfmItems, itemLink, saving, error, onSave, onClose }: Props = $props();

  // The dialog is keyed on one row and closes on save, so the fields are seeded
  // once; untrack keeps that intentional read out of the reactive graph.
  let platValue = $state(untrack(() => String(event.platChange ?? 0)));
  let partnerValue = $state(untrack(() => event.partner ?? ""));
  let typeValue = $state<TradeType>(untrack(() => event.type));
  let creditsValue = $state<string | number>(
    untrack(() => (event.credits == null ? "" : String(event.credits))),
  );
  let taxValue = $state<string | number>(
    untrack(() => (event.tradeTax == null ? "" : String(event.tradeTax))),
  );

  // Only mods and arcanes have a rank to correct.
  const rankFields = $state(
    untrack(() =>
      event.items.flatMap((item, index) => {
        const max = tradeItemMaxRank(item, wfmItems);
        if (max == null) return [];
        const { primary, rank } = tradeItemLabel(item);
        const value: string | number = rank == null ? "" : String(rank);
        const name = itemLink.label(itemKeyBase(itemKey(item)), primary);
        return [{ index, name, max, rank, value }];
      }),
    ),
  );

  /** Undefined for a rank out of bounds, null for one left empty. */
  function parseRank(field: (typeof rankFields)[number]): number | null | undefined {
    if (inputText(field.value) === "") return null;
    const rank = numOrUndef(field.value);
    return rank != null && Number.isInteger(rank) && rank >= 0 && rank <= field.max
      ? rank
      : undefined;
  }

  // A known rank can be corrected but not emptied: that would only lose its price.
  const rankInvalid = (field: (typeof rankFields)[number]): boolean => {
    const rank = parseRank(field);
    return rank === undefined || (rank === null && field.rank != null);
  };

  const platParsed = $derived(numOrUndef(platValue));
  const creditsParsed = $derived(numOrUndef(creditsValue));
  const taxParsed = $derived(numOrUndef(taxValue));
  const platInvalid = $derived(platParsed == null || platParsed < 0);
  // Main refuses a negative credits or tax and drops the whole patch with it, so
  // both take the same floor as platinum instead of failing at the save.
  const creditsInvalid = $derived(
    inputText(creditsValue) !== "" && (creditsParsed == null || creditsParsed < 0),
  );
  const taxInvalid = $derived(inputText(taxValue) !== "" && (taxParsed == null || taxParsed < 0));
  const blocked = $derived(
    saving || platInvalid || creditsInvalid || taxInvalid || rankFields.some(rankInvalid),
  );

  // Only changed fields go in the patch, so main never rewrites untouched values.
  function submit(): void {
    if (blocked) return;
    const patch: LedgerEventPatch = {};
    if (platParsed != null && platParsed !== event.platChange) patch.platChange = platParsed;
    if (partnerValue.trim() !== (event.partner ?? "")) patch.partner = partnerValue.trim();
    if (typeValue !== event.type) patch.type = typeValue;
    // A cleared field unsets the stored value; null is the wire form for that.
    if (inputText(creditsValue) === "") {
      if (event.credits != null) patch.credits = null;
    } else if (creditsParsed != null && creditsParsed !== event.credits) {
      patch.credits = creditsParsed;
    }
    if (inputText(taxValue) === "") {
      if (event.tradeTax != null) patch.tradeTax = null;
    } else if (taxParsed != null && taxParsed !== event.tradeTax) {
      patch.tradeTax = taxParsed;
    }
    const itemRanks = rankFields.flatMap((field) => {
      const rank = parseRank(field);
      return rank == null || rank === field.rank ? [] : [{ index: field.index, rank }];
    });
    if (itemRanks.length > 0) patch.itemRanks = itemRanks;
    onSave(patch);
  }
</script>

<ModalShell ariaLabel={$tr("analysis.editTitle")} {onClose}>
  <div
    class="relative z-10 flex w-[min(32rem,92vw)] flex-col gap-3 rounded-[var(--radius-xl)] border border-border-strong bg-bg-surface p-4 shadow-[var(--ui-panel-shadow)]"
    data-analysis-row-editor={event.id}
  >
    <div class="flex flex-col gap-1">
      <span class="text-sm font-semibold uppercase tracking-wide text-text-muted">
        {$tr("analysis.editTitle")}
      </span>
      <span class="text-xs text-text-muted">{$tr("analysis.editHint")}</span>
    </div>

    <label class="flex flex-col gap-1 text-xs text-text-secondary">
      {$tr("common.platinum")}
      <ThemedInput type="number" min="0" bind:value={platValue} />
      {#if platInvalid}
        <span class="text-danger">{$tr("analysis.invalidNumber")}</span>
      {/if}
    </label>

    <label class="flex flex-col gap-1 text-xs text-text-secondary">
      {$tr("analysis.colPartner")}
      <ThemedInput bind:value={partnerValue} />
    </label>

    <label class="flex flex-col gap-1 text-xs text-text-secondary">
      {$tr("common.type")}
      <ThemedSelect bind:value={typeValue} className="h-8">
        <option value="sale">{$tr("stats.filterSale")}</option>
        <option value="purchase">{$tr("stats.filterPurchase")}</option>
        <option value="trade">{$tr("stats.filterTrade")}</option>
      </ThemedSelect>
    </label>

    <div class="grid grid-cols-2 gap-3">
      <label class="flex flex-col gap-1 text-xs text-text-secondary" data-analysis-field="credits">
        {$tr("common.credits")}
        <ThemedInput type="number" min="0" bind:value={creditsValue} />
        {#if creditsInvalid}
          <span class="text-danger">{$tr("analysis.invalidNumber")}</span>
        {/if}
      </label>
      <label class="flex flex-col gap-1 text-xs text-text-secondary" data-analysis-field="tax">
        {$tr("analysis.tradeTax")}
        <ThemedInput type="number" min="0" bind:value={taxValue} />
        {#if taxInvalid}
          <span class="text-danger">{$tr("analysis.invalidNumber")}</span>
        {/if}
      </label>
    </div>

    {#each rankFields as field (field.index)}
      <label class="flex flex-col gap-1 text-xs text-text-secondary" data-analysis-field="rank">
        {$tr("analysis.itemRank", { name: field.name })}
        <ThemedInput type="number" min="0" max={String(field.max)} bind:value={field.value} />
        {#if rankInvalid(field)}
          <span class="text-danger">{$tr("analysis.invalidNumber")}</span>
        {/if}
      </label>
    {/each}

    {#if error}
      <p class="m-0 text-xs text-danger" data-analysis-row-editor-error>{error}</p>
    {/if}

    <div class="flex justify-end gap-2">
      <ThemedButton onClick={onClose}>{$tr("common.cancel")}</ThemedButton>
      <span data-analysis-row-editor-save>
        <ThemedButton active disabled={blocked} onClick={submit}>
          {saving ? $tr("common.saving") : $tr("common.save")}
        </ThemedButton>
      </span>
    </div>
  </div>
</ModalShell>
