<script lang="ts">
  import DamageCapHitList from "./DamageCapHitList.svelte";
  import { capMultiple, formatHitDamage } from "../../lib/damageCap.js";
  import { DAMAGE_CAP } from "../../../config/shared/damageCapTypes.js";
  import { locale, tr } from "../../lib/i18n.js";
  import type { DamageCapMission } from "../../types/ipc.js";

  interface Props {
    /** Usually one; a recorded read that covers several missions can bring more. */
    missions: DamageCapMission[];
  }

  const { missions }: Props = $props();

  const count = $derived(missions.reduce((sum, mission) => sum + mission.count, 0));
  const record = $derived(Math.max(...missions.map((mission) => mission.maxBase)));
  const rows = $derived(missions.flatMap((mission) => mission.hits.map((hit) => ({ hit }))));
</script>

<div class="flex flex-col gap-1" data-mission-damage-cap>
  <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs">
    <span
      class="font-semibold uppercase tracking-[0.06em] text-text-muted"
      title={$tr("missions.damageCap.hint")}
    >
      {$tr("missions.damageCap.title")}
    </span>
    <span class="tabular-nums text-text-secondary">
      {count === 1
        ? $tr("missions.damageCap.hitsOne", { count })
        : $tr("missions.damageCap.hits", { count })}
    </span>
    <span
      class="font-semibold tabular-nums text-warning"
      title={record > DAMAGE_CAP
        ? $tr("missions.damageCap.multiple", { multiple: capMultiple(record, $locale) })
        : $tr("overlay.damageCap.inexact")}
    >
      {$tr("overlay.damageCap.record", {
        value: formatHitDamage(record, record > DAMAGE_CAP, $locale),
      })}
    </span>
  </div>
  <DamageCapHitList {rows} total={count} />
</div>
