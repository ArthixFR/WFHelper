<script lang="ts">
  import {
    capMultiple,
    damageTypeLabel,
    formatHitDamage,
    groupDamageCapRows,
  } from "../../lib/damageCap.js";
  import { locale, tr } from "../../lib/i18n.js";
  import type { DamageCapHit } from "../../types/ipc.js";
  import SharedMark from "../SharedMark.svelte";

  interface Props {
    /** `mission` names where the hit happened, for a period list. */
    rows: Array<{ hit: DamageCapHit; mission?: string }>;
    class?: string;
  }

  const { rows, class: className = "" }: Props = $props();
  const withMission = $derived(rows.some((row) => row.mission));
  const shown = $derived(groupDamageCapRows(rows));
</script>

<!-- Every row is a subgrid of these columns: the amounts get the width they need, and the
     names truncate, so the list only ever scrolls vertically. -->
<ul
  class="m-0 grid list-none gap-x-3 overflow-x-hidden p-0 text-sm {withMission
    ? 'grid-cols-[minmax(6rem,auto)_minmax(0,3fr)_auto_minmax(0,2fr)_minmax(3.5rem,auto)]'
    : 'grid-cols-[minmax(6rem,auto)_minmax(0,1fr)_auto_minmax(3.5rem,auto)]'} {className}"
  data-damage-cap-hits
>
  {#each shown as { hit, mission, count, missions }, index (`${hit.at}-${index}`)}
    <li class="col-span-full grid grid-cols-subgrid items-baseline py-0.5">
      <span
        class="whitespace-nowrap font-semibold tabular-nums text-text-primary"
        title={hit.exact ? "" : $tr("overlay.damageCap.inexact")}
      >
        {formatHitDamage(hit.base, hit.exact, $locale)}
      </span>
      <span class="flex min-w-0 items-baseline gap-2">
        <span class="truncate" title={hit.sourceType ?? ""}>{hit.sourceLabel}</span>
        {#if hit.mine === false && hit.player}
          <span class="max-w-[50%] shrink-0 truncate text-xs text-accent" data-damage-cap-player>
            {hit.player}
          </span>
          {#if hit.sharedBy}<SharedMark name={hit.sharedBy} class="self-center text-accent" />{/if}
        {/if}
      </span>
      <span class="text-xs text-text-muted">{damageTypeLabel(hit.damageType, $tr)}</span>
      {#if withMission}
        <span class="truncate text-xs text-text-muted" title={mission ?? ""}>
          {mission ??
            (missions > 1 ? $tr("missions.damageCap.missionCount", { count: missions }) : "")}
        </span>
      {/if}
      {#if count > 1}
        <span
          class="text-right text-xs font-semibold tabular-nums text-text-secondary"
          title={$tr("missions.damageCap.hits", { count })}
          data-damage-cap-group-count
        >
          x{count}
        </span>
      {:else}
        <span class="whitespace-nowrap text-right text-xs tabular-nums text-text-muted">
          {capMultiple(hit.base, $locale)}
        </span>
      {/if}
    </li>
  {/each}
</ul>
