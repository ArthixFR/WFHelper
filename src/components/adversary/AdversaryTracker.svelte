<script lang="ts">
  import { onMount } from "svelte";
  import {
    ADVERSARY_FACTIONS,
    fusedValence,
    MAX_VALENCE,
    VALENCE_ELEMENTS,
    type AdversaryFaction,
    type ValenceBonus,
  } from "../../../config/shared/adversaryValence.js";
  import {
    vendorOffers,
    type AdversaryOffer,
    type AdversaryVendorsDoc,
  } from "../../../config/shared/adversaryVendors.js";
  import ItemImage from "../ItemImage.svelte";
  import SearchBox from "../SearchBox.svelte";
  import SortControl from "../SortControl.svelte";
  import ThemedPanel from "../ThemedPanel.svelte";
  import AdversaryAlerts from "./AdversaryAlerts.svelte";
  import {
    ADVERSARY_MAX_FORMA,
    ADVERSARY_MAX_RANK,
    ADVERSARY_SLOTS,
    ADVERSARY_SORTS,
    ADVERSARY_STATES,
    buildAdversaryWeapons,
    defaultAdversaryDirection,
    elementKey,
    filterAdversary,
    sortAdversary,
    summarizeAdversary,
    type AdversarySlot,
    type AdversarySort,
    type AdversaryState,
    type AdversaryWeapon,
  } from "../../lib/adversary.js";
  import { tr, type MessageKey, type Translator } from "../../lib/i18n.js";
  import { itemLabel } from "../../lib/itemLabel.js";
  import { log } from "../../lib/log.js";
  import { buildParsedItemFromDb } from "../../lib/parsedItemFromDb.js";
  import { persistedString } from "../../lib/persistence.js";
  import { clockStore } from "../../lib/timers.js";
  import { loadAdversaryVendors } from "../../lib/world/adversaryVendors.js";
  import { componentOwnership, inventoryData, itemDb } from "../../stores/data.js";
  import { masteryData } from "../../stores/mastery.js";
  import { activeItem } from "../../stores/modals.js";
  import { overlaySettings } from "../../stores/overlaySettings.js";

  const FACTION_LABELS: Record<AdversaryFaction | "all", MessageKey> = {
    all: "common.all",
    kuva: "stats.resource.kuva",
    tenet: "adversary.faction.tenet",
    coda: "adversary.faction.coda",
  };
  const SLOT_LABELS: Record<AdversarySlot | "all", MessageKey> = {
    all: "common.all",
    primary: "adversary.slot.primary",
    secondary: "adversary.slot.secondary",
    melee: "rivens.type.melee",
    archgun: "rivens.type.archgun",
  };
  const STATE_LABELS: Record<AdversaryState, MessageKey> = {
    all: "common.all",
    owned: "common.owned",
    missing: "common.missing",
    improvable: "adversary.state.improvable",
    offered: "adversary.state.offered",
  };
  const SORT_LABELS: Record<AdversarySort, MessageKey> = {
    valence: "adversary.sort.valence",
    rank: "common.rank",
    owned: "common.owned",
    name: "common.name",
    type: "common.type",
  };
  const VENDOR_NAMES: Record<AdversaryOffer["vendor"], string> = {
    tenet: "Ergo Glast",
    coda: "Eleanor",
  };
  const FACTION_KEYS = ["all", ...ADVERSARY_FACTIONS] as const;
  const SLOT_KEYS = ["all", ...ADVERSARY_SLOTS] as const;
  const ELEMENT_KEYS = ["all", ...VALENCE_ELEMENTS];
  const RELOAD_VENDORS_MS = 60 * 60_000;

  const faction = persistedString("mastery-adversary-faction", FACTION_KEYS, "all");
  const slot = persistedString("mastery-adversary-slot", SLOT_KEYS, "all");
  const element = persistedString("mastery-adversary-element", ELEMENT_KEYS, "all");
  const status = persistedString<AdversaryState>(
    "mastery-adversary-state",
    ADVERSARY_STATES,
    "all",
  );
  const sort = persistedString<AdversarySort>("mastery-adversary-sort", ADVERSARY_SORTS, "valence");
  const direction = persistedString(
    "mastery-adversary-direction",
    ["asc", "desc"] as const,
    "desc",
  );

  const clock = clockStore(60_000);
  let search = $state("");
  let alertsOpen = $state(false);
  let vendorsDoc = $state<AdversaryVendorsDoc | null>(null);

  onMount(() => {
    let disposed = false;
    const load = (): void => {
      void loadAdversaryVendors()
        .then((loaded) => {
          if (!disposed) vendorsDoc = loaded;
        })
        .catch((e: unknown) => log.warn("[Adversary] vendor load failed:", e));
    };
    load();
    const timer = setInterval(load, RELOAD_VENDORS_MS);
    return () => {
      disposed = true;
      clearInterval(timer);
    };
  });

  const offers = $derived([
    ...vendorOffers(vendorsDoc, "tenet", $clock),
    ...vendorOffers(vendorsDoc, "coda", $clock),
  ]);
  const weapons = $derived(
    buildAdversaryWeapons($itemDb, $inventoryData, $masteryData?.items ?? [], offers),
  );
  const summary = $derived(summarizeAdversary(weapons));
  const visible = $derived(
    sortAdversary(
      filterAdversary(weapons, {
        faction: $faction,
        slot: $slot,
        element: $element,
        state: $status,
        search,
      }),
      $sort,
      $direction,
    ),
  );
  const alertsOn = $derived($overlaySettings.adversaryAlerts.enabled);

  function selectSort(key: string): void {
    const next = ADVERSARY_SORTS.find((option) => option === key) ?? "valence";
    sort.set(next);
    direction.set(defaultAdversaryDirection(next));
  }

  function openWeapon(weapon: AdversaryWeapon): void {
    const db = $itemDb[weapon.uniqueName];
    if (db) activeItem.set(buildParsedItemFromDb(weapon.uniqueName, db, $componentOwnership));
  }

  function valenceText(valence: ValenceBonus, t: Translator): string {
    const key = elementKey(valence.element);
    return `${valence.bonus}% ${key ? t(key) : valence.element}`;
  }

  function valenceTitle(weapon: AdversaryWeapon, t: Translator): string {
    const lines: string[] = [];
    if (weapon.fusionsLeft > 0) {
      lines.push(t("adversary.fusionsLeft", { count: weapon.fusionsLeft }));
    }
    if (weapon.spareValences.length > 0) {
      const list = weapon.spareValences.map((spare) => valenceText(spare, t)).join(", ");
      lines.push(t("adversary.otherCopies", { list }));
    }
    return lines.join("\n");
  }

  function offerTitle(weapon: AdversaryWeapon, t: Translator): string {
    if (weapon.offerUse === "unowned") return t("mastery.notOwned");
    if (weapon.offerUse === "better") return t("adversary.offer.better");
    if (weapon.offerUse === "fusion" && weapon.valence) {
      return t("adversary.offer.fusion", {
        from: weapon.valence.bonus,
        to: fusedValence(weapon.valence.bonus),
      });
    }
    return "";
  }

  function offerClass(weapon: AdversaryWeapon): string {
    if (weapon.offerUse === "better") return "font-semibold text-success";
    return weapon.offerUse ? "text-info" : "text-text-muted";
  }

  function valenceClass(weapon: AdversaryWeapon): string {
    return (weapon.valence?.bonus ?? 0) >= MAX_VALENCE ? "text-success" : "text-text-primary";
  }
</script>

{#snippet chips<K extends string>(
  row: string,
  label: string,
  keys: readonly K[],
  labels: Record<K, MessageKey>,
  active: K,
  onSelect: (key: K) => void,
)}
  <div class="filter-tabs" role="group" aria-label={label} data-adversary-filter={row}>
    {#each keys as key (key)}
      <button
        type="button"
        class="filter-tab"
        class:active={active === key}
        aria-pressed={active === key}
        data-adversary-option={key}
        onclick={() => onSelect(key)}>{$tr(labels[key])}</button
      >
    {/each}
  </div>
{/snippet}

<div data-adversary-tracker>
  <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
    <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
      {@render chips(
        "faction",
        $tr("adversary.factionLabel"),
        FACTION_KEYS,
        FACTION_LABELS,
        $faction,
        (key) => faction.set(key),
      )}
      {@render chips("slot", $tr("common.type"), SLOT_KEYS, SLOT_LABELS, $slot, (key) =>
        slot.set(key),
      )}
    </div>
    <div class="flex flex-wrap items-center gap-3">
      <span class="text-sm text-text-secondary" data-adversary-summary
        >{$tr("adversary.summary", {
          owned: summary.owned,
          total: summary.total,
          maxed: summary.maxed,
        })}</span
      >
      <button
        type="button"
        class="filter-tab"
        class:active={alertsOn}
        aria-expanded={alertsOpen}
        data-adversary-alerts-toggle
        onclick={() => (alertsOpen = !alertsOpen)}
        >{$tr(alertsOn ? "adversary.alerts.buttonOn" : "adversary.alerts.buttonOff")}</button
      >
    </div>
  </div>

  <div class="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2">
    {@render chips(
      "state",
      $tr("adversary.stateLabel"),
      ADVERSARY_STATES,
      STATE_LABELS,
      $status,
      (key) => status.set(key),
    )}
    <label class="shared-select-group">
      <span class="shared-chip-label">{$tr("adversary.element")}</span>
      <select
        class="shared-filter-select"
        value={$element}
        data-adversary-element
        onchange={(event) => element.set(event.currentTarget.value)}
      >
        {#each ELEMENT_KEYS as key (key)}
          {@const labelKey = elementKey(key)}
          <option value={key}>{labelKey ? $tr(labelKey) : $tr("common.all")}</option>
        {/each}
      </select>
    </label>
    <SortControl
      value={$sort}
      options={ADVERSARY_SORTS.map((key) => [key, $tr(SORT_LABELS[key])] as const)}
      direction={$direction}
      onSelect={selectSort}
      onToggleDirection={() => direction.set($direction === "asc" ? "desc" : "asc")}
    />
    <SearchBox bind:value={search} />
  </div>

  {#if alertsOpen}
    <div class="mb-3 max-w-xl">
      <ThemedPanel className="p-3"><AdversaryAlerts /></ThemedPanel>
    </div>
  {/if}

  {#if !$inventoryData}
    <p class="mb-3 text-sm text-text-muted">{$tr("app.noInventoryLoaded")}</p>
  {/if}

  <div class="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(170px,1fr))]">
    {#each visible as weapon (weapon.uniqueName)}
      {@const owned = weapon.copies > 0}
      <div
        class="item-card group {owned
          ? weapon.fusionsLeft === 0 && weapon.valence
            ? 'border-success/25'
            : ''
          : 'opacity-70'}"
        role="button"
        tabindex="0"
        aria-label={$tr("common.openDetailsFor", { name: itemLabel(weapon) })}
        data-adversary-card={weapon.name}
        data-adversary-faction={weapon.faction}
        onclick={() => openWeapon(weapon)}
        onkeydown={(event) => {
          if (event.key === "Enter" || event.key === " ") openWeapon(weapon);
        }}
      >
        <div
          class="relative flex h-24 items-center justify-center border-b border-border bg-surface-card p-2"
        >
          <ItemImage
            src={weapon.imageUrl || null}
            alt={itemLabel(weapon)}
            auditKey={weapon.name}
            cls="max-h-20 max-w-full"
          />
          {#if weapon.copies > 1}
            <span
              class="absolute left-1.5 top-1.5 rounded-[var(--radius-sm)] border border-info/40 bg-bg-deep/80 px-1 font-display text-[11px] font-bold leading-4 text-info"
              title={$tr("adversary.copies", { count: weapon.copies })}
              data-adversary-copies={weapon.copies}>x{weapon.copies}</span
            >
          {/if}
        </div>
        <div class="item-body">
          <span class="item-name">{itemLabel(weapon)}</span>
          {#if weapon.valence}
            <div title={valenceTitle(weapon, $tr) || undefined}>
              <span
                class="text-sm font-semibold {valenceClass(weapon)}"
                data-adversary-valence={weapon.valence.bonus}
                >{valenceText(weapon.valence, $tr)}</span
              >
              <div class="mt-0.5 h-1 rounded-full bg-border">
                <div
                  class="h-1 rounded-full {weapon.fusionsLeft === 0 ? 'bg-success' : 'bg-accent'}"
                  style:width="{(weapon.valence.bonus / MAX_VALENCE) * 100}%"
                ></div>
              </div>
            </div>
          {/if}
          <span class="item-type" data-adversary-line>
            {#if owned}
              {$tr("rivens.detail.rank", { current: weapon.rank, max: ADVERSARY_MAX_RANK })} · {$tr(
                "adversary.forma",
                { count: weapon.forma, max: ADVERSARY_MAX_FORMA },
              )}
            {:else}
              {$tr(weapon.mastered ? "common.mastered" : "mastery.notOwned")}
            {/if}
          </span>
          {#if weapon.offer}
            <span
              class="text-[11px] {offerClass(weapon)}"
              title={offerTitle(weapon, $tr) || undefined}
              data-adversary-offer={weapon.offerUse ?? "none"}
              >{VENDOR_NAMES[weapon.offer.vendor]}: {valenceText(weapon.offer, $tr)}</span
            >
          {/if}
        </div>
      </div>
    {/each}
  </div>
  {#if visible.length === 0}
    <p class="text-sm text-text-muted">
      {$tr(weapons.length > 0 ? "adversary.noMatch" : "world.noData")}
    </p>
  {/if}
  {#if offers.length > 0}
    <p class="mt-3 text-xs text-text-muted">{$tr("dailies.vendorBonusWiki")}</p>
  {/if}
</div>
