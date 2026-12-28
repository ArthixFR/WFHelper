<script lang="ts">
  import { locale, tr, type MessageKey } from "../../lib/i18n.js";
  import { waveTimeLabel, type MissionPhase } from "../../lib/missionStats.js";

  interface Props {
    phases: MissionPhase[];
    durationSec: number;
  }

  const { phases, durationSec }: Props = $props();

  const LABEL_KEYS: Record<MissionPhase["key"], MessageKey> = {
    "target-found": "missions.stats.phase.search",
    "target-captured": "missions.stats.phase.capture",
    exterminated: "missions.stats.phase.exterminate",
    "boss-reached": "missions.stats.phase.bossReach",
    "boss-killed": "missions.stats.phase.bossFight",
    sabotaged: "missions.stats.phase.sabotage",
    "hostage-freed": "missions.stats.phase.hostage",
    vault: "missions.stats.phase.vault",
    "vault-alarm": "missions.stats.phase.vaultAlarm",
    "terminal-reached": "missions.stats.phase.terminalReach",
    "terminal-done": "missions.stats.phase.terminalDefend",
    "cell-reached": "missions.stats.phase.cellReach",
    "cell-cleared": "missions.stats.phase.cellClear",
    cache: "missions.stats.phase.cache",
    hive: "missions.stats.phase.hive",
    "derelict-reached": "missions.stats.phase.space",
    "derelict-cache": "missions.stats.phase.derelict",
    "ship-opened": "missions.stats.phase.shipOpen",
    "ship-boarded": "missions.stats.phase.space",
    "ship-cleared": "missions.stats.phase.ship",
    "fighters-cleared": "missions.stats.phase.fighters",
    "crewships-cleared": "missions.stats.phase.crewships",
    "base-destroyed": "missions.stats.phase.base",
    extraction: "missions.stats.phase.extraction",
  };
</script>

<figure class="m-0 flex min-w-0 flex-col gap-1.5" data-mission-phases>
  <figcaption class="text-xs font-semibold uppercase tracking-[0.06em] text-text-muted">
    {$tr("missions.stats.phases")}
  </figcaption>
  <dl class="m-0 flex flex-col gap-1 text-xs">
    {#each phases as phase, i (i)}
      <div class="flex items-center gap-3" data-mission-phase={phase.key}>
        <dt class="w-44 shrink-0 truncate text-text-secondary">
          {$tr(LABEL_KEYS[phase.key], { index: phase.index ?? "" })}
        </dt>
        <div class="relative h-3 min-w-0 flex-1 rounded-[4px] bg-bg-raised" aria-hidden="true">
          <span
            class="absolute inset-y-0 min-w-0.5 rounded-[4px] bg-accent"
            style="left:{(phase.fromSec / durationSec) * 100}%; width:{((phase.toSec -
              phase.fromSec) /
              durationSec) *
              100}%"
          ></span>
        </div>
        <dd class="m-0 w-14 shrink-0 text-right tabular-nums text-text-primary">
          {waveTimeLabel(phase.toSec - phase.fromSec, $locale)}
        </dd>
      </div>
    {/each}
  </dl>
</figure>
