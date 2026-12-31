<script lang="ts">
  import { onMount } from "svelte";

  import SettingsRow from "./SettingsRow.svelte";
  import SettingsSection from "./SettingsSection.svelte";
  import type {
    AddFriendError,
    FriendLinkStatus,
    SquadFriendView,
    SquadShareState,
    TestFriendResult,
  } from "../../../config/shared/squadShareTypes.js";
  import { tr, type MessageKey } from "../../lib/i18n.js";
  import { confirmWithDialog, invoke, on } from "../../lib/ipc.js";

  const STATUS_KEYS: Record<FriendLinkStatus, MessageKey> = {
    idle: "squadShare.status.idle",
    connecting: "squadShare.status.connecting",
    connected: "squadShare.status.connected",
    offline: "squadShare.status.offline",
    unreachable: "squadShare.status.unreachable",
    outdated: "squadShare.status.outdated",
  };
  const TEST_KEYS: Record<TestFriendResult, MessageKey> = {
    connected: "squadShare.test.connected",
    offline: "squadShare.test.offline",
    unreachable: "squadShare.test.unreachable",
    outdated: "squadShare.test.outdated",
  };
  const ERROR_KEYS: Record<AddFriendError, MessageKey> = {
    invalid: "squadShare.error.invalid",
    "own-code": "squadShare.error.ownCode",
    known: "squadShare.error.known",
    "name-taken": "squadShare.error.nameTaken",
    full: "squadShare.error.full",
  };

  let share: SquadShareState | null = $state(null);
  let draft = $state("");
  let message: { text: string; failed: boolean } | null = $state(null);
  /** Last test of each friend; "running" while it goes on. */
  let tests: Record<string, TestFriendResult | "running"> = $state({});

  onMount(() => {
    const stop = on("squad-share-updated", (next) => (share = next));
    void invoke("getSquadShare").then((next) => (share = next));
    return stop;
  });

  async function setEnabled(enabled: boolean): Promise<void> {
    message = null;
    share = await invoke("setSquadShareEnabled", enabled);
  }

  async function copyCode(): Promise<void> {
    if (!share?.code) return;
    try {
      await navigator.clipboard.writeText(share.code);
      message = { text: $tr("common.copied"), failed: false };
    } catch {
      message = { text: $tr("common.clipboardUnavailableInThisEnvironment"), failed: true };
    }
  }

  async function addFriend(): Promise<void> {
    const result = await invoke("addSquadFriend", draft);
    if (!result.ok) {
      message = { text: $tr(ERROR_KEYS[result.error]), failed: true };
      return;
    }
    share = result.state;
    draft = "";
    message = { text: $tr("squadShare.added", { name: result.name }), failed: false };
  }

  async function removeFriend(friend: SquadFriendView): Promise<void> {
    const text = $tr("squadShare.removeConfirm", { name: friend.name });
    if (!(await confirmWithDialog(text, $tr))) return;
    share = await invoke("removeSquadFriend", friend.key);
  }

  async function testFriend(key: string): Promise<void> {
    tests[key] = "running";
    try {
      tests[key] = await invoke("testSquadFriend", key);
    } catch {
      tests[key] = "unreachable";
    }
  }

  function friendHint(friend: SquadFriendView): string {
    const test = tests[friend.key];
    if (test === "running") return $tr("squadShare.test.running");
    if (test) return $tr(TEST_KEYS[test]);
    return $tr(friend.active ? STATUS_KEYS[friend.status] : "squadShare.status.paused");
  }
</script>

<SettingsSection
  title={$tr("squadShare.title")}
  description={$tr("squadShare.desc")}
  info={$tr("squadShare.info")}
  sectionId="squad-share"
>
  {#if share}
    <div class="mt-2.5 grid gap-1">
      <SettingsRow label={$tr("squadShare.enable")} dataSetting="squad-share-enabled">
        <input
          type="checkbox"
          checked={share.enabled}
          onchange={(event) => setEnabled(event.currentTarget.checked)}
        />
      </SettingsRow>

      {#if share.enabled}
        <SettingsRow
          label={$tr("squadShare.code")}
          hint={$tr(share.code ? "squadShare.codeHint" : "squadShare.noName")}
          dataSetting="squad-share-code"
          as="div"
          inputRow
          wrapControl
        >
          <span class="flex flex-wrap items-center justify-end gap-2">
            <input
              type="text"
              class="settings-input"
              readonly
              value={share.code ?? ""}
              data-squad-share-code
            />
            <button class="btn-secondary btn-sm" disabled={!share.code} onclick={copyCode}
              >{$tr("settings.copy")}</button
            >
          </span>
        </SettingsRow>
        {#if !share.persistable}
          <p class="m-0 text-xs text-warning">{$tr("squadShare.notPersistable")}</p>
        {/if}

        <SettingsRow
          label={$tr("squadShare.add")}
          hint={$tr("squadShare.addHint")}
          dataSetting="squad-share-add"
          as="div"
          inputRow
          wrapControl
        >
          <span class="flex flex-wrap items-center justify-end gap-2">
            <input
              type="text"
              class="settings-input"
              autocomplete="off"
              spellcheck="false"
              placeholder="WFH1-..."
              bind:value={draft}
              data-squad-share-draft
            />
            <button
              class="btn-secondary btn-sm"
              disabled={!draft.trim()}
              onclick={addFriend}
              data-squad-share-add>{$tr("settings.fissureAdd")}</button
            >
          </span>
        </SettingsRow>
        {#if message}
          <p
            class={["m-0 text-xs", message.failed ? "text-danger" : "text-text-secondary"]}
            role="status"
            data-squad-share-message
          >
            {message.text}
          </p>
        {/if}

        {#each share.friends as friend (friend.key)}
          <SettingsRow
            label={friend.name}
            hint={friendHint(friend)}
            dataSetting="squad-share-friend"
            as="div"
            wrapControl
            dimmed={!friend.active}
          >
            <span class="flex flex-wrap items-center justify-end gap-2">
              <label class="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={friend.active}
                  onchange={async (event) => {
                    share = await invoke(
                      "setSquadFriendActive",
                      friend.key,
                      event.currentTarget.checked,
                    );
                  }}
                />
                {$tr("squadShare.active")}
              </label>
              <button
                class="btn-secondary btn-sm"
                disabled={!friend.active || tests[friend.key] === "running"}
                onclick={() => testFriend(friend.key)}>{$tr("squadShare.testButton")}</button
              >
              <button class="btn-secondary btn-sm" onclick={() => removeFriend(friend)}
                >{$tr("common.delete")}</button
              >
            </span>
          </SettingsRow>
        {/each}

        <SettingsRow
          label={$tr("squadShare.showHits")}
          hint={$tr("squadShare.showHitsHint")}
          dataSetting="squad-share-hits"
        >
          <input
            type="checkbox"
            checked={share.showFriendHits}
            onchange={async (event) => {
              share = await invoke("setSquadShareShowHits", event.currentTarget.checked);
            }}
          />
        </SettingsRow>
      {/if}
    </div>
  {/if}
</SettingsSection>
