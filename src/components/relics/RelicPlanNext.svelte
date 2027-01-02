<script lang="ts">
  import SegmentedControl from "../SegmentedControl.svelte";
  import SharedMark from "../SharedMark.svelte";
  import {
    planPartKey,
    shortPrimeName,
    type RelicPlanOpening,
  } from "../../../config/shared/relicPlan.js";
  import type { SquadShareState } from "../../../config/shared/squadShareTypes.js";
  import { locale, tr, type MessageKey } from "../../lib/i18n.js";
  import { invoke, on } from "../../lib/ipc.js";
  import { itemLabel } from "../../lib/itemLabel.js";
  import { RELIC_QUALITY_LABEL_KEY, relicTierIcon } from "../../lib/relic.js";
  import { formatPlanChance } from "../../lib/relic/planFormat.js";
  import { currentView } from "../../stores/app.js";
  import { relicDb } from "../../stores/relics.js";
  import {
    correctOpening,
    forgetOpening,
    patchRelicPlan,
    PLAN_FISSURES,
    relicPlanSettings,
    relicPlanState,
    type PlanFissure,
    type RelicPlanView,
  } from "../../stores/relicPlan.js";

  interface Props {
    view: RelicPlanView;
  }

  const { view }: Props = $props();

  const NEXT_ROWS = 4;
  const MAX_OPENINGS_SHOWN = 6;
  const MAX_CHOICES = 12;
  const FISSURE_KEYS: Record<PlanFissure, MessageKey> = {
    Lith: "relics.tier.lith",
    Meso: "relics.tier.meso",
    Neo: "relics.tier.neo",
    Axi: "relics.tier.axi",
    Omnia: "relics.tier.omnia",
  };

  let share: SquadShareState | null = $state(null);
  let correcting: number | null = $state(null);

  $effect(() => {
    const stop = on("squad-share-updated", (next) => (share = next));
    void invoke("getSquadShare").then((next) => (share = next));
    return stop;
  });

  const fissures = $derived(
    PLAN_FISSURES.map((fissure) => ({ value: fissure, label: $tr(FISSURE_KEYS[fissure]) })),
  );
  const fissureLabel = $derived($tr(FISSURE_KEYS[$relicPlanSettings.fissure]));
  const current = $derived(view.queue[0]);
  const next = $derived(view.queue.slice(1, 1 + NEXT_ROWS));
  const more = $derived(Math.max(0, view.queue.length - 1 - NEXT_ROWS));
  const planParts = $derived(
    new Set(view.goals.flatMap((goal) => goal.parts.map((part) => part.key))),
  );
  const openings = $derived(
    [...$relicPlanState.openings].reverse().slice(0, correcting === null ? 1 : MAX_OPENINGS_SHOWN),
  );

  function friendsWanting(uniqueName: string | null | undefined): string {
    if (!uniqueName) return "";
    const key = planPartKey(uniqueName);
    return $relicPlanState.friends
      .filter((friend) => friend.parts.some((part) => planPartKey(part.uniqueName ?? "") === key))
      .map((friend) => friend.name)
      .join(", ");
  }

  function takenPart(opening: RelicPlanOpening): string | null {
    if (!opening.picked || !planParts.has(planPartKey(opening.picked))) return null;
    const card = opening.options.find((option) => option.uniqueName === opening.picked);
    const part = view.goals
      .flatMap((goal) => goal.parts)
      .find(({ key }) => key === planPartKey(opening.picked ?? ""));
    return shortPrimeName(itemLabel(card ?? part?.reward));
  }

  /** The cards of the screen; without them, what the relic can give or the parts looked for. */
  function choicesOf(opening: RelicPlanOpening): RelicPlanOpening["options"] {
    if (opening.options.length > 0) return opening.options;
    const group = opening.relic ? $relicDb?.groups[opening.relic] : undefined;
    const rewards =
      group?.qualities.intact?.rewards ?? [...view.needs.values()].map((part) => part.reward);
    return rewards.slice(0, MAX_CHOICES).map(({ uniqueName, name, displayName }) => ({
      uniqueName: uniqueName ?? null,
      name,
      ...(displayName ? { displayName } : {}),
    }));
  }

  async function correct(id: number, picked: string | null): Promise<void> {
    correcting = null;
    await correctOpening(id, picked);
  }

  async function forget(id: number): Promise<void> {
    correcting = null;
    await forgetOpening(id);
  }
</script>

{#snippet parts(entry: RelicPlanView["queue"][number])}
  <span class="flex flex-wrap gap-1 text-xs">
    {#each entry.mine as reward (reward.name)}
      <span class="plan-chip border-accent/50 bg-accent/10 text-accent"
        >{shortPrimeName(itemLabel(reward))}</span
      >
    {/each}
    {#each entry.friends as reward (reward.name)}
      <span class="plan-chip border-info/45 bg-info/10 text-info"
        >{shortPrimeName(itemLabel(reward))} · {friendsWanting(reward.uniqueName)}</span
      >
    {/each}
  </span>
{/snippet}

<aside
  class="grid content-start gap-3 rounded-[var(--radius-lg)] border border-border-strong bg-[var(--ui-panel-bg)] p-3.5 text-sm"
  aria-label={$tr("relicPlan.next")}
  data-relic-plan-next
>
  <div class="flex items-baseline justify-between gap-2">
    <h3 class="m-0 font-display text-lg font-semibold text-text-primary">
      {$tr("relicPlan.next")}
    </h3>
    {#if $relicPlanState.openings.length > 0}
      <span class="text-xs text-text-muted"
        >{$tr("relicPlan.opened", { count: $relicPlanState.openings.length })}</span
      >
    {/if}
  </div>
  <span>
    <SegmentedControl
      value={$relicPlanSettings.fissure}
      options={fissures}
      onChange={(fissure) => patchRelicPlan({ fissure })}
    />
  </span>
  <p class="m-0 text-xs text-text-secondary">
    {$tr("relicPlan.nextHint")}
    {#if $relicPlanSettings.fissure === "Omnia"}{$tr("relicPlan.omniaHint")}{/if}
  </p>

  {#each openings as opening (opening.id)}
    {@const took = takenPart(opening)}
    <div class="grid gap-1.5" data-relic-plan-opening={took ? "took" : "nothing"}>
      <div class="flex items-start justify-between gap-2">
        {#if took}
          <strong class="text-success">{$tr("overlay.plan.took", { part: took })}</strong>
        {:else}
          <strong class="text-text-secondary"
            >{opening.relic
              ? $tr("overlay.plan.nothingIn", { name: opening.relic })
              : $tr("overlay.plan.nothing")}</strong
          >
        {/if}
        <button
          type="button"
          class="shrink-0 border-0 bg-transparent p-0 text-xs text-text-muted underline underline-offset-2 hover:text-accent"
          aria-expanded={correcting === opening.id}
          data-relic-plan-correct
          onclick={() => (correcting = correcting === opening.id ? null : opening.id)}
          >{$tr("relicPlan.correct")}</button
        >
      </div>
      {#if opening.source === "guess"}
        <span class="text-xs text-text-muted">{$tr("relicPlan.guessed")}</span>
      {/if}
      {#if correcting === opening.id}
        <div class="flex flex-wrap gap-1.5" data-relic-plan-choices>
          {#each choicesOf(opening) as option, index (index)}
            <button
              type="button"
              class="btn-secondary btn-sm"
              aria-pressed={option.uniqueName === opening.picked}
              onclick={() => correct(opening.id, option.uniqueName)}
              >{shortPrimeName(itemLabel(option))}</button
            >
          {/each}
          <button
            type="button"
            class="btn-secondary btn-sm"
            onclick={() => correct(opening.id, null)}>{$tr("relicPlan.tookNothing")}</button
          >
          <button type="button" class="btn-secondary btn-sm" onclick={() => forget(opening.id)}
            >{$tr("relicPlan.notOpened")}</button
          >
        </div>
      {/if}
    </div>
  {/each}

  {#if current}
    <div
      class="grid gap-2 rounded-[var(--radius-lg)] border border-accent bg-accent/10 p-3"
      data-relic-plan-current={current.group.key}
    >
      <div class="flex items-center gap-3">
        <img
          src={relicTierIcon(current.group.tier)}
          alt=""
          class="h-12 w-12 shrink-0 object-contain"
        />
        <span class="min-w-0 flex-1">
          <strong class="block font-display text-2xl font-semibold leading-none text-accent-bright"
            >{current.group.name}</strong
          >
          <span class="text-text-secondary"
            >{$tr(RELIC_QUALITY_LABEL_KEY[current.quality])} ×{current.left}</span
          >
        </span>
        <span class="text-right">
          <strong class="block text-lg leading-tight tabular-nums text-text-primary"
            >{formatPlanChance(current.chance, $locale)}</strong
          >
          <span class="text-xs text-text-muted"
            >{$tr(current.mine.length > 0 ? "relicPlan.perOpening" : "relicPlan.forFriends")}</span
          >
        </span>
      </div>
      {@render parts(current)}
    </div>
  {:else}
    <p class="m-0 text-text-muted">{$tr("overlay.plan.empty", { era: fissureLabel })}</p>
  {/if}

  {#if next.length > 0}
    <div>
      <h4 class="m-0 text-xs font-normal text-text-muted">{$tr("relicPlan.then")}</h4>
      <ol class="m-0 list-none p-0">
        {#each next as entry (entry.group.key)}
          <li
            class="flex items-start gap-2 border-b border-border-subtle py-1.5"
            data-relic-plan-then={entry.group.key}
          >
            <img
              src={relicTierIcon(entry.group.tier)}
              alt=""
              class="h-7 w-7 shrink-0 object-contain"
            />
            <span class="grid min-w-0 gap-1">
              <span class="font-display text-base font-semibold leading-tight text-text-primary"
                >{entry.group.name}
                <span class="font-body text-xs font-normal text-text-muted">×{entry.left}</span
                ></span
              >
              {@render parts(entry)}
            </span>
          </li>
        {/each}
      </ol>
      {#if more > 0}
        <span class="text-xs text-text-muted">{$tr("overlay.plan.more", { count: more })}</span>
      {/if}
    </div>
  {/if}

  <label class="flex cursor-pointer items-center gap-2 text-text-primary">
    <input
      type="checkbox"
      checked={$relicPlanSettings.showInGame}
      data-relic-plan-in-game
      onchange={(event) => patchRelicPlan({ showInGame: event.currentTarget.checked })}
    />
    {$tr("relicPlan.showInGame")}
  </label>

  <div class="grid gap-2 border-t border-border-subtle pt-3">
    <h3 class="m-0 font-display text-lg font-semibold text-text-primary">
      {$tr("relicPlan.squad")}
    </h3>
    {#if share?.enabled}
      <label class="flex cursor-pointer items-start gap-2 text-text-primary">
        <input
          type="checkbox"
          class="mt-0.5"
          checked={$relicPlanSettings.share}
          data-relic-plan-share
          onchange={(event) => patchRelicPlan({ share: event.currentTarget.checked })}
        />
        <span
          >{$tr("relicPlan.share")}
          <span class="block text-xs text-text-muted">{$tr("relicPlan.shareHint")}</span></span
        >
      </label>
      <label class="flex cursor-pointer items-center gap-2 text-text-primary">
        <input
          type="checkbox"
          checked={$relicPlanSettings.countFriends}
          onchange={(event) => patchRelicPlan({ countFriends: event.currentTarget.checked })}
        />
        {$tr("relicPlan.countFriends")}
      </label>
      {#each $relicPlanState.friends as friend (friend.name)}
        <div class="grid gap-1" data-relic-plan-friend={friend.name}>
          <span class="flex items-center gap-1.5">
            <strong class="text-info">{friend.name}</strong>
            <SharedMark name={friend.name} />
            <span class="text-xs text-text-muted">{$tr("relicPlan.friendWants")}</span>
          </span>
          <span class="flex flex-wrap gap-1 text-xs">
            {#each friend.parts as part, index (index)}
              <span class="plan-chip border-info/45 bg-info/10 text-info"
                >{shortPrimeName(itemLabel(part))}</span
              >
            {/each}
          </span>
        </div>
      {:else}
        <p class="m-0 text-xs text-text-muted">{$tr("relicPlan.noFriend")}</p>
      {/each}
    {:else if share}
      <p class="m-0 text-xs text-text-muted">{$tr("relicPlan.shareOff")}</p>
      <button
        type="button"
        class="btn-secondary btn-sm justify-self-start"
        onclick={() => currentView.set("settings")}>{$tr("common.settings")}</button
      >
    {/if}
  </div>
</aside>
