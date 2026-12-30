<script lang="ts">
  import { onMount } from "svelte";
  import type { AdversaryAlerts } from "../../../config/runtime/overlaySettings.js";
  import { tr, type MessageKey } from "../../lib/i18n.js";
  import { invoke } from "../../lib/ipc.js";
  import { log } from "../../lib/log.js";
  import {
    applyOverlaySettingsResponse,
    ensureOverlaySettingsLoaded,
    overlaySettings,
  } from "../../stores/overlaySettings.js";
  import SettingsRow from "../settings/SettingsRow.svelte";

  const OPTIONS: ReadonlyArray<{
    key: Exclude<keyof AdversaryAlerts, "enabled">;
    labelKey: MessageKey;
  }> = [
    { key: "tenet", labelKey: "adversary.alerts.tenet" },
    { key: "coda", labelKey: "adversary.alerts.coda" },
    { key: "unowned", labelKey: "adversary.alerts.unowned" },
    { key: "fusion", labelKey: "adversary.alerts.fusion" },
  ];

  const alerts = $derived($overlaySettings.adversaryAlerts);
  let saving = $state(false);

  onMount(() => void ensureOverlaySettingsLoaded());

  async function save(key: keyof AdversaryAlerts, value: boolean): Promise<void> {
    saving = true;
    try {
      const saved = await invoke("setOverlaySettings", {
        adversaryAlerts: { ...alerts, [key]: value },
      });
      if (saved) applyOverlaySettingsResponse(saved);
    } catch (e) {
      log.error("[Adversary] saving the shop alerts failed:", e);
    } finally {
      saving = false;
    }
  }
</script>

<div data-adversary-alerts>
  <h4 class="m-0 mb-1 text-sm font-bold text-text-primary">{$tr("adversary.alerts.title")}</h4>
  <p class="m-0 mb-1.5 text-xs text-text-secondary">{$tr("adversary.alerts.desc")}</p>
  <div class="grid gap-1">
    <SettingsRow label={$tr("adversary.alerts.enabled")} dataSetting="adversary-alerts-enabled">
      <input
        type="checkbox"
        checked={alerts.enabled}
        disabled={saving}
        onchange={(event) => save("enabled", event.currentTarget.checked)}
      />
    </SettingsRow>
    {#each OPTIONS as option (option.key)}
      <SettingsRow
        label={$tr(option.labelKey)}
        dataSetting="adversary-alerts-{option.key}"
        dimmed={!alerts.enabled}
      >
        <input
          type="checkbox"
          checked={alerts[option.key]}
          disabled={saving || !alerts.enabled}
          onchange={(event) => save(option.key, event.currentTarget.checked)}
        />
      </SettingsRow>
    {/each}
  </div>
</div>
