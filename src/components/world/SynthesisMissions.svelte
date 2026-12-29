<script lang="ts">
  import { tr } from "../../lib/i18n.js";
  import type { SynthesisTarget } from "../../../config/shared/synthesisTypes.js";

  interface Props {
    target: SynthesisTarget;
  }

  const { target }: Props = $props();
</script>

<div class="synthesis" data-synthesis-missions>
  {#if target.missions.length === 0}
    <p class="synthesis-note">{$tr("overlay.synthesis.noMission")}</p>
  {:else}
    {#each target.missions as mission, index (mission.nodeId)}
      <div class="synthesis-row" data-synthesis-mission={mission.nodeId}>
        <span class="synthesis-type" class:synthesis-type--best={index === 0}
          >{mission.mission}</span
        >
        <span class="synthesis-node">{mission.node} ({mission.planet})</span>
        <span class="synthesis-level"
          >{$tr("dailies.levelRange", {
            min: String(mission.minLevel),
            max: String(mission.maxLevel),
          })}</span
        >
      </div>
    {/each}
    <p class="synthesis-note">{$tr("dailies.simarisSource")}</p>
  {/if}
</div>

<style>
  .synthesis {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    padding: 0.1rem 0.75rem 0.5rem 2.05rem;
  }

  .synthesis-row {
    align-items: baseline;
    display: grid;
    font-size: 0.72rem;
    gap: 0.6rem;
    grid-template-columns: 7.5rem minmax(0, 1fr) auto;
  }

  .synthesis-type {
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .synthesis-type--best {
    color: var(--accent);
  }

  .synthesis-node {
    color: var(--text-primary);
  }

  .synthesis-level {
    color: var(--text-secondary);
    white-space: nowrap;
  }

  .synthesis-note {
    color: var(--text-secondary);
    font-size: 0.66rem;
    margin: 0;
    opacity: 0.75;
  }
</style>
