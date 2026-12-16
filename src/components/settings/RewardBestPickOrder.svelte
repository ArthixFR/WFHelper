<script lang="ts">
  import { overlaySettings, applyOverlaySettingsResponse } from "../../stores/overlaySettings.js";
  import { invoke } from "../../lib/ipc.js";
  import { tr, type MessageKey } from "../../lib/i18n.js";
  import {
    normalizeRewardBestPick,
    type RewardBestPickCriterion,
    type RewardBestPickRule,
  } from "../../../config/shared/rewardBestPick.js";

  const LABEL_KEYS: Record<RewardBestPickCriterion, MessageKey> = {
    partPrice: "settings.rewardBestPickPartPrice",
    setPrice: "settings.rewardBestPickSetPrice",
    missingPart: "settings.rewardBestPickMissingPart",
    unmastered: "settings.rewardBestPickUnmastered",
    ducats: "settings.rewardBestPickDucats",
  };

  let saving = $state(false);
  let failed = $state(false);
  const rules = $derived(normalizeRewardBestPick($overlaySettings.rewardBestPick));
  const enabledCount = $derived(rules.filter((rule) => rule.enabled).length);

  async function persist(next: RewardBestPickRule[]): Promise<void> {
    saving = true;
    failed = false;
    try {
      const saved = await invoke("setOverlaySettings", { rewardBestPick: next });
      if (saved) applyOverlaySettingsResponse(saved);
    } catch {
      failed = true;
    } finally {
      saving = false;
    }
  }

  function move(index: number, step: -1 | 1): void {
    const target = index + step;
    if (target < 0 || target >= rules.length) return;
    const next = rules.map((rule) => ({ ...rule }));
    [next[index], next[target]] = [next[target], next[index]];
    void persist(next);
  }

  function toggle(index: number, enabled: boolean): void {
    void persist(rules.map((rule, at) => (at === index ? { ...rule, enabled } : { ...rule })));
  }
</script>

<div class="grid gap-1.5" data-setting="reward-best-pick">
  <span>
    {$tr("settings.rewardBestPickTitle")}
    <span class="block text-xs text-text-secondary">{$tr("settings.rewardBestPickHint")}</span>
  </span>
  <ol class="m-0 grid list-none gap-1 p-0">
    {#each rules as rule, index (rule.criterion)}
      <li
        class="flex items-center gap-2 rounded border border-border px-2 py-1 text-sm"
        data-reward-best-pick={rule.criterion}
      >
        <span class="w-4 text-right text-xs text-text-secondary">{index + 1}</span>
        <label class="flex flex-1 items-center gap-2" class:text-text-secondary={!rule.enabled}>
          <input
            type="checkbox"
            checked={rule.enabled}
            disabled={saving || (rule.enabled && enabledCount === 1)}
            onchange={(event) => toggle(index, event.currentTarget.checked)}
          />
          {$tr(LABEL_KEYS[rule.criterion])}
        </label>
        <button
          type="button"
          class="btn-secondary btn-sm px-1.5"
          title={$tr("settings.rewardBestPickUp")}
          aria-label={$tr("settings.rewardBestPickUp")}
          disabled={saving || index === 0}
          onclick={() => move(index, -1)}>&uarr;</button
        >
        <button
          type="button"
          class="btn-secondary btn-sm px-1.5"
          title={$tr("settings.rewardBestPickDown")}
          aria-label={$tr("settings.rewardBestPickDown")}
          disabled={saving || index === rules.length - 1}
          onclick={() => move(index, 1)}>&darr;</button
        >
      </li>
    {/each}
  </ol>
  {#if failed}
    <p role="alert" class="m-0 text-xs text-danger">{$tr("settings.saveFailed")}</p>
  {/if}
</div>
