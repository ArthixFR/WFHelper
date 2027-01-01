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

<!-- Every cell truncates, so the list only ever scrolls vertically. -->
<ul
  class="m-0 flex list-none flex-col overflow-x-hidden p-0 text-sm {className}"
  data-damage-cap-hits
>
  {#each shown as { hit, mission, count, missions }, index (`${hit.at}-${index}`)}
    <li
      class="grid items-baseline gap-3 py-0.5 {withMission
        ? 'grid-cols-[6rem_minmax(0,1fr)_auto_minmax(0,10rem)_3.5rem]'
        : 'grid-cols-[6rem_minmax(0,1fr)_auto_3.5rem]'}"
    >
      <span
        class="font-semibold tabular-nums text-text-primary"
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
        <span class="text-right text-xs tabular-nums text-text-muted">
          {capMultiple(hit.base, $locale)}
        </span>
      {/if}
    </li>
  {/each}
</ul>
