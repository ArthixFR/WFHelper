<script lang="ts">
  import MissionStats from "./MissionStats.svelte";
  import { locale, tr } from "../../lib/i18n.js";
  import { endedAtLabel, missionName, missionTypeLabel } from "../../lib/missionRewardRows.js";
  import type { MissionRewardSummaryView } from "../../types/ipc.js";

  interface Props {
    mission: MissionRewardSummaryView;
  }

  const { mission }: Props = $props();
</script>

{#if mission.stats}
  <MissionStats stats={mission.stats} missionType={mission.missionType} />
{/if}
<!-- A read that covers several missions mixes their rewards, but the log told them apart. -->
{#each mission.runs ?? [] as run, i (i)}
  <section
    class="flex min-w-0 flex-col gap-2 rounded-[var(--radius-md)] border border-border/60 px-3 py-2"
    data-mission-run={run.missionType}
  >
    <h4 class="m-0 flex flex-wrap items-baseline gap-x-2 text-sm font-semibold text-text-primary">
      {missionName(run, $tr("common.unknown"))}
      {#if run.nodeLabel}
        <span class="text-xs font-normal text-text-muted">{missionTypeLabel(run.missionType)}</span>
      {/if}
      <span class="text-xs font-normal tabular-nums text-text-muted">
        {endedAtLabel(run.endedAt, $locale)}
      </span>
    </h4>
    <MissionStats stats={run.stats} missionType={run.missionType} />
  </section>
{/each}
