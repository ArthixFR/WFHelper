<script lang="ts">
  import ItemImage from "../ItemImage.svelte";
  import { fallbackNameFromUniqueName } from "../../../config/shared/displayName.js";
  import type { MissionRelic } from "../../../config/shared/missionStatsTypes.js";
  import { locale, tr } from "../../lib/i18n.js";
  import { waveTimeLabel } from "../../lib/missionStats.js";
  import { itemDb } from "../../stores/data.js";

  interface Props {
    relics: MissionRelic[];
  }

  const { relics }: Props = $props();

  const rows = $derived(
    relics.map(({ item, openedAfterSec }) => {
      const entry = item === null ? undefined : $itemDb[item];
      const englishName = item === null ? null : entry?.name || fallbackNameFromUniqueName(item);
      return {
        name: entry?.displayName || englishName,
        englishName,
        imageUrl: entry?.imageUrl ?? null,
        openedAfterSec,
      };
    }),
  );
</script>

<section class="flex min-w-0 flex-col gap-1" data-mission-relics>
  <h4 class="m-0 text-xs font-semibold uppercase tracking-[0.06em] text-text-muted">
    {$tr("missions.stats.relics")}
  </h4>
  <p class="m-0 text-xs text-text-muted">{$tr("missions.stats.relicsHint")}</p>
  <ol class="m-0 flex max-h-[260px] list-none flex-col overflow-y-auto p-0 text-xs">
    {#each rows as row, i (i)}
      <li class="flex min-w-0 items-center gap-2 py-0.5" data-mission-relic>
        <span class="w-5 shrink-0 text-right tabular-nums text-text-muted">{i + 1}</span>
        {#if row.imageUrl}<ItemImage
            src={row.imageUrl}
            alt=""
            auditKey={row.englishName}
            cls="!h-6 !w-6 shrink-0"
          />{/if}
        <span class="min-w-0 truncate {row.name === null ? 'text-text-muted' : 'text-text-primary'}"
          >{row.name ?? $tr("missions.stats.relicUnknown")}</span
        >
        {#if row.openedAfterSec !== null}
          <span class="ml-auto shrink-0 tabular-nums text-text-secondary">
            {$tr("missions.stats.relicOpened", {
              time: waveTimeLabel(row.openedAfterSec, $locale),
            })}
          </span>
        {/if}
      </li>
    {/each}
  </ol>
</section>
