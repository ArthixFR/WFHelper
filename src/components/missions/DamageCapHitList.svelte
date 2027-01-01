<script lang="ts">
  import { SvelteMap, SvelteSet } from "svelte/reactivity";

  import { DAMAGE_CAP } from "../../../config/shared/damageCapTypes.js";
  import {
    capMultiple,
    damageTypeLabel,
    formatHitDamage,
    groupDamageCapWeapons,
    type DamageCapWeapon,
  } from "../../lib/damageCap.js";
  import { formatNumber } from "../../lib/format.js";
  import { locale, tr } from "../../lib/i18n.js";
  import type { DamageCapHit } from "../../types/ipc.js";
  import SharedMark from "../SharedMark.svelte";
  import Chevron from "./Chevron.svelte";

  interface Props {
    /** `mission` names where the hit happened, for a period list. */
    rows: Array<{ hit: DamageCapHit; mission?: string }>;
    /** Hits counted in the missions: older versions did not list them all. */
    total: number;
  }

  const { rows, total }: Props = $props();

  /** Weapons with a line of their own; the rest share one. */
  const MAIN_WEAPONS = 5;
  const HITS_PAGE = 200;
  const OTHERS = "others";

  const weapons = $derived(groupDamageCapWeapons(rows));
  // A line for a single other weapon would only hide it.
  const mainCount = $derived(weapons.length > MAIN_WEAPONS + 1 ? MAIN_WEAPONS : weapons.length);
  const others = $derived(weapons.slice(mainCount));
  const unlisted = $derived(total - weapons.reduce((sum, { count }) => sum + count, 0));
  const withMission = $derived(rows.some((row) => row.mission));
  const withPlayer = $derived(weapons.some((weapon) => weapon.player));

  const opened = new SvelteSet<string>();
  const shownHits = new SvelteMap<string, number>();

  function toggle(key: string): void {
    if (!opened.delete(key)) opened.add(key);
  }

  function countOf(list: readonly DamageCapWeapon[]): number {
    return list.reduce((sum, { count }) => sum + count, 0);
  }

  function strongest(list: readonly DamageCapWeapon[]): DamageCapHit {
    return list.map(({ best }) => best).reduce((a, b) => (b.base > a.base ? b : a));
  }

  function amountTitle(hit: DamageCapHit): string {
    if (!hit.exact || hit.base <= DAMAGE_CAP) return $tr("overlay.damageCap.inexact");
    return $tr("missions.damageCap.multiple", { multiple: capMultiple(hit.base, $locale) });
  }
</script>

{#snippet amount(hit: DamageCapHit)}
  <span class="whitespace-nowrap tabular-nums" title={amountTitle(hit)} data-damage-cap-amount>
    {formatHitDamage(hit.base, hit.exact, $locale)}
  </span>
{/snippet}

{#snippet line(
  key: string,
  label: string,
  count: number,
  best: DamageCapHit,
  weapon?: DamageCapWeapon,
)}
  <button
    type="button"
    class="col-span-full grid cursor-pointer grid-cols-subgrid items-baseline border-0 bg-transparent px-1 py-1 text-left text-sm text-text-primary hover:bg-bg-hover"
    aria-expanded={opened.has(key)}
    data-damage-cap-toggle
    onclick={() => toggle(key)}
  >
    <span class="flex min-w-0 items-baseline gap-1.5">
      <Chevron open={opened.has(key)} class="text-text-muted" />
      <span class="truncate" title={weapon?.sourceType ?? ""}>{label}</span>
    </span>
    {#if withPlayer}
      <span class="flex min-w-0 items-baseline gap-1 text-xs text-accent">
        {#if weapon?.player}
          <span class="truncate" data-damage-cap-player>{weapon.player}</span>
          {#if weapon.sharedBy}<SharedMark name={weapon.sharedBy} class="self-center" />{/if}
        {/if}
      </span>
    {/if}
    <span class="text-right tabular-nums text-text-secondary" data-damage-cap-count>
      {formatNumber(count, $locale)}
    </span>
    <span class="text-right font-semibold">{@render amount(best)}</span>
  </button>
{/snippet}

{#snippet weaponItem(weapon: DamageCapWeapon)}
  {@const shown = shownHits.get(weapon.key) ?? HITS_PAGE}
  {@const more = Math.min(HITS_PAGE, weapon.exact.length - shown)}
  <li
    class="col-span-full grid grid-cols-subgrid border-t border-border/40"
    data-damage-cap-weapon={weapon.sourceLabel}
  >
    {@render line(weapon.key, weapon.sourceLabel, weapon.count, weapon.best, weapon)}
    {#if opened.has(weapon.key)}
      <div class="col-span-full max-h-72 overflow-y-auto pb-2 pl-6 pr-3">
        <ul
          class="m-0 grid list-none gap-x-4 p-0 text-sm {withMission
            ? 'grid-cols-[auto_auto_minmax(0,1fr)]'
            : 'grid-cols-[auto_minmax(0,1fr)]'}"
          data-damage-cap-hits
        >
          {#each weapon.exact.slice(0, shown) as { hit, mission }, index (`${hit.at}-${index}`)}
            <li class="col-span-full grid grid-cols-subgrid items-baseline py-0.5">
              {@render amount(hit)}
              <span class="text-xs text-text-muted">{damageTypeLabel(hit.damageType, $tr)}</span>
              {#if withMission}
                <span class="truncate text-right text-xs text-text-muted" title={mission ?? ""}>
                  {mission ?? ""}
                </span>
              {/if}
            </li>
          {/each}
          {#if weapon.past}
            <li class="col-span-full grid grid-cols-subgrid items-baseline py-0.5">
              {@render amount(weapon.past.hit)}
              <span
                class="text-xs font-semibold tabular-nums text-text-secondary"
                title={$tr("missions.damageCap.hits", { count: weapon.past.count })}
                data-damage-cap-past
              >
                ×{formatNumber(weapon.past.count, $locale)}
              </span>
              {#if withMission}
                {@const missions = weapon.past.missions}
                <span class="truncate text-right text-xs text-text-muted" title={missions[0] ?? ""}>
                  {missions.length > 1
                    ? $tr("missions.damageCap.missionCount", { count: missions.length })
                    : (missions[0] ?? "")}
                </span>
              {/if}
            </li>
          {/if}
        </ul>
        {#if more > 0}
          <button
            type="button"
            class="cursor-pointer border-0 bg-transparent p-0 pt-1 text-xs text-text-secondary hover:text-accent"
            data-damage-cap-more
            onclick={() => shownHits.set(weapon.key, shown + HITS_PAGE)}
          >
            {$tr("browse.showMore", { n: more })}
          </button>
        {/if}
      </div>
    {/if}
  </li>
{/snippet}

<!-- Every line is a subgrid of these columns: the amounts get the width they need, and the
     names truncate. -->
<div
  class="grid gap-x-4 {withPlayer
    ? 'grid-cols-[minmax(0,1fr)_minmax(0,auto)_auto_auto]'
    : 'grid-cols-[minmax(0,1fr)_auto_auto]'}"
  data-damage-cap-weapons
>
  <div class="col-span-full grid grid-cols-subgrid px-1 text-xs text-text-muted">
    <span>{$tr("common.weapon")}</span>
    {#if withPlayer}<span>{$tr("missions.damageCap.player")}</span>{/if}
    <span class="text-right">{$tr("missions.damageCap.count")}</span>
    <span class="text-right">{$tr("missions.damageCap.best")}</span>
  </div>
  <ul class="col-span-full m-0 grid list-none grid-cols-subgrid p-0">
    {#each weapons.slice(0, mainCount) as weapon (weapon.key)}
      {@render weaponItem(weapon)}
    {/each}
    {#if others.length > 0}
      <li
        class="col-span-full grid grid-cols-subgrid border-t border-border/40"
        data-damage-cap-others
      >
        {@render line(
          OTHERS,
          $tr("missions.damageCap.others", { count: others.length }),
          countOf(others),
          strongest(others),
        )}
        {#if opened.has(OTHERS)}
          <ul class="col-span-full m-0 grid list-none grid-cols-subgrid p-0 pl-4">
            {#each others as weapon (weapon.key)}
              {@render weaponItem(weapon)}
            {/each}
          </ul>
        {/if}
      </li>
    {/if}
  </ul>
  {#if unlisted > 0}
    <p class="col-span-full m-0 px-1 pt-1 text-xs text-text-muted" data-damage-cap-unlisted>
      {$tr(unlisted === 1 ? "missions.damageCap.unlistedOne" : "missions.damageCap.unlisted", {
        count: formatNumber(unlisted, $locale),
      })}
    </p>
  {/if}
</div>
