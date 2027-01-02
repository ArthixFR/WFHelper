// The relic plan's main side: takes the plan from the Plan tab, follows the relics opened
// in game, and serves the overlay, the tab and the friends' apps from the same list.

import ctx from "./context";
import { addInventoryListener, getLoadedInventoryModifiedAt } from "./inventoryIpc";
import { assertMainRendererSender, handleAuthorized, onAuthorized } from "./ipcSecurity";
import { parseOwnedRelicCounts } from "./overlay/relicSelection";
import { broadcastToRenderers } from "./popoutIpc";
import * as rewardOverlayIpc from "./rewardOverlayIpc";
import {
  RELIC_PLAN_CORRECT,
  RELIC_PLAN_FORGET,
  RELIC_PLAN_GET_STATE,
  RELIC_PLAN_SET,
  RELIC_PLAN_STATE,
} from "../config/shared/ipcChannels";
import { storeItemPath } from "../config/shared/itemPath";
import {
  normalizeRelicPlanPush,
  pickedParts,
  planPartKey,
  planQueue,
  shortPrimeName,
  totalPlanCount,
  wantedPartKeys,
  withoutOpened,
  type PlanQueueEntry,
  type RelicPlanFriend,
  type RelicPlanOverlay,
  type RelicPlanState,
} from "../config/shared/relicPlan";
import { RELIC_QUALITY_MODES } from "../config/shared/relicPlannerView";
import { addLineListener, addLogResetListener, isMissionEndLine } from "../services/eeLogMonitor";
import { inventorySyncId, syncIdTime } from "../services/gameMemoryInventory";
import * as itemDatabase from "../services/itemDatabase";
import { createRelicPlanSession, planFissureOf } from "../services/relicPlanSession";
import * as relicService from "../services/relicService";
import { MAX_SHARED_PARTS, MAX_SHARED_RELICS } from "../services/squadProtocol";
import { squadShare } from "../services/squadShare";

const OWN_REWARD = /VoidProjections: local player gets reward (\/Lotus\/\S+)/;
const OVERLAY_ROWS = 4;

type Group = ReturnType<typeof relicService.getRelicDatabase>["groups"][string];
type Reward = Group["qualities"][string]["rewards"][number];
type Entry = PlanQueueEntry<Group, Reward>;

const session = createRelicPlanSession({
  planned: () => queue(currentFissure()).map(toPlanned),
  onChange: changed,
});

function currentFissure(): string | null {
  return planFissureOf(ctx.activeFissureTier);
}

function ownedNow(): ReturnType<typeof withoutOpened> {
  const { byUniqueName } = relicService.getRelicDatabase();
  const owned = parseOwnedRelicCounts(ctx.currentInventoryData, byUniqueName);
  return withoutOpened(owned, session.openings());
}

function queue(fissure: string | null, countFriends = true): Entry[] {
  const plan = session.plan();
  if (!plan) return [];
  const friendsWant = new Set(
    countFriends && plan.countFriends
      ? squadShare
          .friendRelicPlans()
          .flatMap((friend) => friend.plan.parts.map(({ item }) => planPartKey(item)))
      : [],
  );
  return planQueue<Group, Reward>({
    groups: Object.values(relicService.getRelicDatabase().groups),
    owned: ownedNow(),
    wanted: wantedPartKeys(plan.parts, session.openings()),
    friendsWant,
    excluded: new Set(plan.excluded),
    fissure,
    squadSize: plan.squadSize,
    order: plan.order,
  });
}

function toPlanned({ group, quality }: Entry) {
  const rewards = new Set(
    RELIC_QUALITY_MODES.flatMap((mode) => group.qualities[mode]?.rewards ?? []).flatMap(
      ({ uniqueName }) => (uniqueName ? [planPartKey(uniqueName)] : []),
    ),
  );
  return { key: group.key, quality, rewards };
}

function itemName(uniqueName: string): { name: string; displayName?: string } {
  const name = itemDatabase.lookupItem(uniqueName)?.name ?? uniqueName.split("/").pop() ?? "";
  return { name, ...itemDatabase.localizedNameFields(uniqueName, name) };
}

const shortLabel = (item: { name: string; displayName?: string }): string =>
  shortPrimeName(item.displayName || item.name);

function friends(): RelicPlanFriend[] {
  const { byUniqueName } = relicService.getRelicDatabase();
  return squadShare.friendRelicPlans().map(({ name, plan }) => ({
    name,
    parts: plan.parts.map(({ item, need }) => ({ uniqueName: item, need, ...itemName(item) })),
    relics: plan.relics.flatMap(({ relic, count }) => {
      const key = byUniqueName[relic]?.groupKey;
      return key ? [{ key, count }] : [];
    }),
  }));
}

function state(): RelicPlanState {
  return { openings: session.openings(), friends: friends(), fissure: currentFissure() };
}

/** What the relic screen shows of the plan; null leaves it to the usual ranking. */
function overlayPlan(era: string | null): RelicPlanOverlay | null {
  const plan = session.plan();
  if (!plan?.showInGame) return null;
  const others = friends();
  if (!session.isActive() && !(plan.countFriends && others.length > 0)) return null;

  // Requiem relics are no part of a plan, and their fissure takes nothing else.
  if (era && !planFissureOf(era)) return null;
  const fissure = planFissureOf(era);
  const entries = queue(fissure);
  const { groups } = relicService.getRelicDatabase();
  const owned = ownedNow();
  const wantedBy = (uniqueName: string | null): string[] =>
    others
      .filter((friend) =>
        friend.parts.some(
          (part) => planPartKey(part.uniqueName ?? "") === planPartKey(uniqueName ?? ""),
        ),
      )
      .map((friend) => friend.name);

  const openings = session.openings();
  const last = openings[openings.length - 1];
  const keys = new Set(plan.parts.map((part) => planPartKey(part.uniqueName)));
  const took = last?.picked && keys.has(planPartKey(last.picked)) ? itemName(last.picked) : null;
  return {
    fissure,
    opened: openings.length,
    last: last ? { relic: last.relic, took: took ? shortLabel(took) : null } : null,
    more: Math.max(0, entries.length - OVERLAY_ROWS),
    rows: entries.slice(0, OVERLAY_ROWS).map((entry) => ({
      relic: entry.group.name,
      quality: entry.quality,
      left: entry.left,
      chance: entry.chance,
      parts: [
        ...entry.mine.map((reward) => ({ label: shortLabel(reward), friends: [] })),
        ...entry.friends.map((reward) => ({
          label: shortLabel(reward),
          friends: wantedBy(reward.uniqueName),
        })),
      ],
    })),
    friends: others.map(({ name, relics }) => {
      const next = relics.find(
        ({ key }) => fissure === null || fissure === "Omnia" || groups[key]?.tier === fissure,
      );
      return {
        name,
        relic: next ? groups[next.key].name : null,
        owned: next ? totalPlanCount(owned[next.key]) : 0,
      };
    }),
  };
}

function publish(): void {
  const plan = session.plan();
  if (!plan?.share || !session.isActive()) {
    squadShare.publishRelicPlan(null);
    return;
  }
  const picked = pickedParts(session.openings());
  const parts = plan.parts
    .map(({ uniqueName, need }) => ({
      item: uniqueName,
      need: need - (picked.get(planPartKey(uniqueName)) ?? 0),
    }))
    .filter(({ need }) => need > 0)
    .slice(0, MAX_SHARED_PARTS);
  const relics = queue(null, false).flatMap(({ group, left }) => {
    const relic = group.qualities.intact?.uniqueName;
    return relic ? [{ relic, count: left }] : [];
  });
  squadShare.publishRelicPlan({ parts, relics: relics.slice(0, MAX_SHARED_RELICS) });
}

function changed(): void {
  publish();
  refresh();
}

/** The tab and the relic screen, without telling friends anything new. */
function refresh(): void {
  broadcastToRenderers(RELIC_PLAN_STATE, state());
  rewardOverlayIpc.refreshRelicPlan();
}

function onLine(line: string): void {
  const reward = OWN_REWARD.exec(line);
  if (reward) session.onOwnReward(storeItemPath(reward[1]));
  else if (isMissionEndLine(line)) session.onMissionEnd();
}

/** A friend's plan came, changed or went. */
export const onFriendPlans = refresh;

/** The game entered or left a fissure. */
export const onFissureChanged = refresh;

/** What a finished mission gave, as the mission rewards read it. */
export function onMissionRewards(
  items: ReadonlyArray<{ uniqueName: string; count: number }>,
): void {
  session.onMissionRewards(items);
}

export function register(): void {
  rewardOverlayIpc.setRelicPlanSource({
    overlayPlan,
    isActive: session.isActive,
    onOpened: session.onOpened,
  });
  addLineListener(onLine);
  // A game that closed or crashed ends its mission without a line.
  addLogResetListener(() => session.onMissionEnd());
  addInventoryListener((data) => {
    const syncId = inventorySyncId(data);
    session.onInventory(
      syncId ? syncIdTime(syncId) : (getLoadedInventoryModifiedAt() ?? Date.now()),
    );
    publish();
    rewardOverlayIpc.refreshRelicPlan();
  });

  handleAuthorized(RELIC_PLAN_GET_STATE, assertMainRendererSender, () => state());
  onAuthorized(RELIC_PLAN_SET, assertMainRendererSender, (_event, raw: unknown) => {
    const plan = normalizeRelicPlanPush(raw);
    if (plan) session.setPlan(plan);
  });
  handleAuthorized(
    RELIC_PLAN_CORRECT,
    assertMainRendererSender,
    (_event, id: unknown, picked: unknown) => {
      if (typeof id === "number" && (picked === null || typeof picked === "string")) {
        session.correct(id, picked);
      }
      return state();
    },
  );
  handleAuthorized(RELIC_PLAN_FORGET, assertMainRendererSender, (_event, id: unknown) => {
    if (typeof id === "number") session.forget(id);
    return state();
  });
}
