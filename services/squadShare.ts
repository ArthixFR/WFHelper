// Live mission data shared with friends in the same squad. The host sends what a client's
// log lacks; everyone sends their own hits past the damage cap, since the host's log misses
// those on living enemies. A friend is only believed for that part, under the name their
// code was added with.

import type {
  AddFriendResult,
  FriendLinkStatus,
  SquadShareState,
  TestFriendResult,
} from "../config/shared/squadShareTypes";
import { formatFriendCode, isPlayerName, parseFriendCode, publicKeyOfSeed } from "./friendCode";
import { withScope } from "./logger";
import type { SharedMissionStats } from "./missionStats";
import type { SharedArbiRun } from "./sharedArbiRun";
import type { SharedPtRun } from "./sharedPtRun";
import type { SharedPayout } from "./squadPayout";
import { createSquadLink, type SquadLink } from "./squadLink";
import type { LinkEvent } from "./squadLinkNode";
import {
  MAX_ENDED_AGO_SEC,
  MAX_HITS_PER_MESSAGE,
  toSharedHit,
  type MissionMessage,
  type ResultMessage,
  type SharedHit,
  type SharedRelicPlan,
  type SquadMessage,
} from "./squadProtocol";
import {
  MAX_FRIENDS,
  squadShareStore,
  type SquadShareConfig,
  type SquadShareStore,
  type StoredFriend,
} from "./squadShareStore";
import { createSquadTracker } from "./squadTracker";

const log = withScope("squadShare");

/** The host sends its figures every 2 s; past this they no longer describe the mission. */
const MISSION_STALE_MS = 10_000;
/** A weapon can go past the cap many times a second. */
const HIT_BATCH_MS = 250;
const MAX_WAITING_HITS = 200;
/** A link that drops is mostly back within seconds; until then its friend still counts. */
const GRACE_MS = 30_000;

export interface SharedMission extends MissionMessage {
  /** The friend who hosts. */
  from: string;
}

/** Capped hits a friend's app told of. */
export interface HitReport {
  /** The friend. */
  from: string;
  /** Who dealt them: the friend, or a teammate or this player when the friend hosts. */
  player: string;
  mine: boolean;
  /** They are a friend too, and not only in the squad. */
  friend: boolean;
  hits: SharedHit[];
}

interface SquadShareDeps {
  store: SquadShareStore;
  createLink: (deps: { onEvent: (event: LinkEvent) => void }) => SquadLink;
  now?: () => number;
}

interface Listeners {
  onChange: (state: SquadShareState) => void;
  onHits: (report: HitReport) => void;
  onResult: (result: SharedMissionStats) => void;
  onPayout: (payout: SharedPayout, from: string) => void;
  onArbitrationRun: (run: SharedArbiRun, from: string) => void;
  /** `listed` tells that the host's log had this player in it. */
  onProfitTakerRun: (run: SharedPtRun, from: string, listed: boolean) => void;
  /** A friend's relic plan came, changed or went. */
  onRelicPlans: () => void;
}

interface FriendRelicPlan {
  name: string;
  plan: SharedRelicPlan;
}

export function createSquadShare({ store, createLink, now = Date.now }: SquadShareDeps) {
  const squad = createSquadTracker();
  const statuses = new Map<string, FriendLinkStatus>();
  const missions = new Map<string, { at: number; message: MissionMessage }>();
  const link = createLink({ onEvent });
  let config: SquadShareConfig | null = null;
  let listeners: Listeners | null = null;
  let running = false;
  let linkRunning = false;
  let hosting = false;
  /** When the link of a friend dropped; none while it holds or once their app is gone. */
  const lostAt = new Map<string, number>();
  /** Hits on their way to each friend; a teammate's come with their name. */
  const waitingHits = new Map<string, { at: number; hit: SharedHit; player: string | null }[]>();
  let hitTimer: ReturnType<typeof setTimeout> | null = null;
  /** What each friend gets once, even between two links: the last message of each kind,
   *  and the friends it still has to reach. */
  const owed = new Map<SquadMessage["type"], { make: () => SquadMessage; to: string[] }>();
  /** This player's relic plan, and the friends whose app has it as it stands. */
  let relicPlan: SharedRelicPlan | null = null;
  const planSentTo = new Set<string>();
  const planKnownTo = new Set<string>();
  const friendPlans = new Map<string, SharedRelicPlan>();

  function current(): SquadShareConfig {
    config ??= store.load();
    return config;
  }

  function update(change: Partial<SquadShareConfig>): void {
    config = { ...current(), ...change };
    store.save(config);
  }

  function activeFriends(): StoredFriend[] {
    return running ? current().friends.filter((friend) => friend.active) : [];
  }

  function inSquad(friend: StoredFriend): boolean {
    return squad.has(friend.name);
  }

  function isLinked(friend: StoredFriend): boolean {
    return statuses.get(friend.key) === "connected" && inSquad(friend);
  }

  function linkedFriends(): StoredFriend[] {
    return activeFriends().filter(isLinked);
  }

  /** Linked, or between two links. */
  function isNear(friend: StoredFriend): boolean {
    const lost = lostAt.get(friend.key);
    return isLinked(friend) || (inSquad(friend) && lost !== undefined && now() - lost <= GRACE_MS);
  }

  function nearFriends(): StoredFriend[] {
    return activeFriends().filter(isNear);
  }

  function state(): SquadShareState {
    const { enabled, showFriendHits, friends, seed } = current();
    const playerName = squad.self() ?? current().playerName;
    return {
      enabled,
      showFriendHits,
      playerName,
      code:
        enabled && seed && isPlayerName(playerName)
          ? formatFriendCode({ key: publicKeyOfSeed(Buffer.from(seed, "hex")), name: playerName })
          : null,
      persistable: store.canKeepSeed(),
      friends: friends.map((friend) => ({
        ...friend,
        inSquad: running && inSquad(friend),
        status: running && inSquad(friend) ? (statuses.get(friend.key) ?? "idle") : "idle",
      })),
    };
  }

  function changed(): void {
    listeners?.onChange(state());
  }

  function syncWanted(): void {
    link.setWanted(
      activeFriends()
        .filter(inSquad)
        .map((friend) => friend.key),
    );
  }

  function syncFriends(): void {
    const keys = activeFriends().map((friend) => friend.key);
    for (const key of [...statuses.keys()]) {
      if (keys.includes(key)) continue;
      statuses.delete(key);
      lostAt.delete(key);
      missions.delete(key);
      planSentTo.delete(key);
      friendPlans.delete(key);
    }
    // Without a friend there is nobody to be found by, so nothing goes on the network.
    if (keys.length === 0) stopLink();
    else if (linkRunning) link.setFriends(keys);
    else startLink(keys);
    syncWanted();
  }

  function startLink(keys: string[]): void {
    const { seed } = current();
    if (!seed) return;
    linkRunning = true;
    link.start(seed, keys);
  }

  function stopLink(): void {
    if (!linkRunning) return;
    linkRunning = false;
    link.stop();
  }

  function onEvent(event: LinkEvent): void {
    const friend = activeFriends().find(({ key }) => key === event.key);
    if (!friend) return;
    if (event.type === "status") {
      if (event.status === "connected" || event.status === "offline") lostAt.delete(friend.key);
      else if (statuses.get(friend.key) === "connected") lostAt.set(friend.key, now());
      statuses.set(friend.key, event.status);
      // A link that came back may be to an app that was restarted.
      planSentTo.delete(friend.key);
      if (event.status === "connected") {
        flushHits();
        flushOwed();
        flushRelicPlan();
      }
      if (event.status === "offline") friendPlans.delete(friend.key);
      if (inSquad(friend)) {
        log.info(`[SquadShare] ${friend.name}: ${event.status}`);
        changed();
        listeners?.onRelicPlans();
      }
    } else if (inSquad(friend)) {
      onMessage(friend, event.message);
    }
  }

  function onMessage(friend: StoredFriend, message: SquadMessage): void {
    if (message.type === "hits") {
      onHits(friend, friend.name, message.hits);
    } else if (message.type === "squad-hits") {
      if (squad.mayHost(friend.name)) onHits(friend, message.player, message.hits);
    } else if (message.type === "mission") {
      if (squad.mayHost(friend.name)) missions.set(friend.key, { at: now(), message });
    } else if (message.type === "result") {
      if (squad.mayHost(friend.name)) onResult(friend, message);
    } else if (message.type === "payout") {
      if (squad.mayHost(friend.name)) listeners?.onPayout(message.payout, friend.name);
    } else if (message.type === "arbitration-run") {
      if (squad.mayHost(friend.name)) listeners?.onArbitrationRun(message.run, friend.name);
    } else if (message.type === "profit-taker-run") {
      if (!squad.mayHost(friend.name)) return;
      const self = squad.self()?.toLowerCase();
      const listed = message.run.players.some((name) => name.toLowerCase() === self);
      listeners?.onProfitTakerRun(message.run, friend.name, listed);
    } else if (message.type === "relic-plan") {
      if (message.plan) friendPlans.set(friend.key, message.plan);
      else friendPlans.delete(friend.key);
      listeners?.onRelicPlans();
    } else {
      missions.delete(friend.key);
    }
  }

  function onHits(friend: StoredFriend, player: string, hits: SharedHit[]): void {
    const name = player.toLowerCase();
    const mine = squad.self()?.toLowerCase() === name;
    const isFriend = nearFriends().some((other) => other.name.toLowerCase() === name);
    if (isFriend ? !current().showFriendHits : !mine && !squad.has(player)) return;
    listeners?.onHits({ from: friend.name, player, mine, friend: isFriend, hits });
  }

  function onResult(
    friend: StoredFriend,
    { missionType, endedAgoSec, stats }: ResultMessage,
  ): void {
    log.info(`[SquadShare] ${friend.name}: ${missionType} is over, ${stats.kills ?? 0} kills`);
    const endedAt = now() - endedAgoSec * 1_000;
    listeners?.onResult({ missionType, endedAt, stats, from: friend.name });
  }

  function broadcast(message: SquadMessage): void {
    for (const friend of linkedFriends()) link.send(friend.key, message);
  }

  /** Sends what waits for the linked friends; the rest waits for its friend's link. */
  function flushHits(): void {
    const near = nearFriends();
    for (const [key, waiting] of waitingHits) {
      const friend = near.find((candidate) => candidate.key === key);
      if (friend && !isLinked(friend)) continue;
      waitingHits.delete(key);
      if (!friend) continue;
      const fresh = waiting.filter(({ at }) => now() - at <= GRACE_MS);
      for (const player of new Set(fresh.map((entry) => entry.player))) {
        const all = fresh.filter((entry) => entry.player === player).map(({ hit }) => hit);
        for (let from = 0; from < all.length; from += MAX_HITS_PER_MESSAGE) {
          const hits = all.slice(from, from + MAX_HITS_PER_MESSAGE);
          link.send(key, player ? { type: "squad-hits", player, hits } : { type: "hits", hits });
        }
      }
    }
  }

  function flushOwed(): void {
    const near = nearFriends();
    for (const [type, message] of owed) {
      message.to = message.to.filter((key) => {
        const friend = near.find((candidate) => candidate.key === key);
        if (!friend) return false;
        if (!isLinked(friend)) return true;
        link.send(key, message.make());
        return false;
      });
      if (message.to.length === 0) owed.delete(type);
    }
  }

  /** To the linked friends whose app does not have it as it stands. */
  function flushRelicPlan(): void {
    for (const { key } of linkedFriends()) {
      if (planSentTo.has(key)) continue;
      planSentTo.add(key);
      // An app that was never told of a plan has none to take back.
      if (!relicPlan && !planKnownTo.has(key)) continue;
      if (relicPlan) planKnownTo.add(key);
      else planKnownTo.delete(key);
      link.send(key, { type: "relic-plan", plan: relicPlan });
    }
  }

  function owe(type: SquadMessage["type"], make: () => SquadMessage): void {
    owed.set(type, { make, to: nearFriends().map(({ key }) => key) });
    flushOwed();
  }

  function squadChanged(): void {
    if (!running) return;
    const name = squad.self();
    if (isPlayerName(name) && name !== current().playerName) update({ playerName: name });
    syncWanted();
    flushRelicPlan();
    changed();
    listeners?.onRelicPlans();
  }

  return {
    state,

    /** Starts with the app; the link itself waits for the setting and a first friend. */
    init(nextListeners: Listeners): void {
      listeners = nextListeners;
      running = current().enabled;
      if (running && !current().seed) update({ seed: store.newSeed() });
      syncFriends();
    },

    shutdown(): void {
      running = false;
      if (hitTimer) clearTimeout(hitTimer);
      stopLink();
    },

    isRunning: () => running,

    setEnabled(enabled: boolean): SquadShareState {
      update({ enabled, ...(enabled ? { seed: current().seed ?? store.newSeed() } : {}) });
      running = enabled;
      syncFriends();
      changed();
      return state();
    },

    setShowFriendHits(showFriendHits: boolean): SquadShareState {
      update({ showFriendHits });
      changed();
      return state();
    },

    addFriend(text: string): AddFriendResult {
      const code = parseFriendCode(text);
      if (!code) return { ok: false, error: "invalid" };
      const { friends, seed } = current();
      const name = code.name.toLowerCase();
      if (
        (seed && code.key === publicKeyOfSeed(Buffer.from(seed, "hex"))) ||
        name === state().playerName?.toLowerCase()
      ) {
        return { ok: false, error: "own-code" };
      }
      if (friends.some(({ key }) => key === code.key)) return { ok: false, error: "known" };
      // Two keys for one name would let either speak for that player.
      if (friends.some((friend) => friend.name.toLowerCase() === name)) {
        return { ok: false, error: "name-taken" };
      }
      if (friends.length >= MAX_FRIENDS) return { ok: false, error: "full" };
      update({ friends: [...friends, { ...code, active: true }] });
      syncFriends();
      changed();
      return { ok: true, name: code.name, state: state() };
    },

    removeFriend(key: string): SquadShareState {
      update({ friends: current().friends.filter((friend) => friend.key !== key) });
      syncFriends();
      changed();
      return state();
    },

    setFriendActive(key: string, active: boolean): SquadShareState {
      update({
        friends: current().friends.map((friend) =>
          friend.key === key ? { ...friend, active } : friend,
        ),
      });
      syncFriends();
      changed();
      return state();
    },

    async testFriend(key: string): Promise<TestFriendResult> {
      if (!activeFriends().some((friend) => friend.key === key)) return "unreachable";
      return link.test(key);
    },

    /** Takes file lines alone: complete, in order, and never repeated by DBWIN. Of several,
     *  only where they lead counts, so no friend of an earlier squad is called. */
    onLines(lines: readonly string[], gameOver = false): void {
      let changes = false;
      for (const line of lines) if (squad.feedLine(line)) changes = true;
      if (gameOver) squad.reset();
      if (changes) squadChanged();
    },

    /** The game ended or started over. */
    onSquadOver(): void {
      if (squad.isEmpty()) return;
      squad.reset();
      squadChanged();
    },

    isInSquad: () => !squad.isEmpty(),

    /** Someone is there to send to. */
    hasLinkedFriend: () => linkedFriends().length > 0,

    /** The mission this player hosts, or null once there is none. */
    publishMission(mission: Omit<MissionMessage, "type"> | null): void {
      if (mission) broadcast({ type: "mission", ...mission });
      else if (hosting) broadcast({ type: "mission-over" });
      hosting = mission !== null;
    },

    /** The mission this player hosts has paid a rotation or round. */
    publishPayout(payout: SharedPayout): void {
      broadcast({ type: "payout", payout });
    },

    /** A mission this player hosted is over. */
    publishResult({ missionType, endedAt, stats }: Omit<SharedMissionStats, "from">): void {
      const shared = { ...stats, relics: [] };
      owe("result", () => {
        const agoSec = Math.max(0, now() - endedAt) / 1_000;
        const endedAgoSec = Math.min(MAX_ENDED_AGO_SEC, agoSec);
        return { type: "result", missionType, endedAgoSec, stats: shared };
      });
    },

    /** An arbitration this player hosted is over. */
    publishArbitrationRun(run: SharedArbiRun): void {
      owe("arbitration-run", () => ({ type: "arbitration-run", run }));
    },

    /** A Profit-Taker this player hosted is over. */
    publishProfitTakerRun(run: SharedPtRun): void {
      owe("profit-taker-run", () => ({ type: "profit-taker-run", run }));
    },

    /** What this player looks for in relics; null while they keep it to themselves. */
    publishRelicPlan(plan: SharedRelicPlan | null): void {
      if (JSON.stringify(plan) === JSON.stringify(relicPlan)) return;
      relicPlan = plan;
      planSentTo.clear();
      flushRelicPlan();
    },

    /** The plans of the friends in the squad. */
    friendRelicPlans(): FriendRelicPlan[] {
      return nearFriends().flatMap(({ key, name }) => {
        const plan = friendPlans.get(key);
        return plan ? [{ name, plan }] : [];
      });
    },

    /** A hit of this player's, or one of `player`'s that only the host's log has. */
    publishHit(hit: SharedHit, player: string | null = null): void {
      // A friend's app refuses a whole message for a name it cannot make out.
      if (player !== null && !isPlayerName(player)) return;
      const entry = { at: now(), hit: toSharedHit(hit), player };
      for (const { key } of nearFriends()) {
        const waiting = waitingHits.get(key) ?? [];
        if (waiting.length < MAX_WAITING_HITS) waitingHits.set(key, [...waiting, entry]);
      }
      if (waitingHits.size === 0) return;
      hitTimer ??= setTimeout(() => {
        hitTimer = null;
        flushHits();
      }, HIT_BATCH_MS);
    },

    /** This player hosts, as far as the log tells. */
    isSelfHost: () => squad.isSelfHost(),

    showsFriendHits: () => current().showFriendHits,

    /** The app of this player sends the hits their own log has. */
    sendsOwnHits(player: string): boolean {
      const name = player.toLowerCase();
      return nearFriends().some((friend) => friend.name.toLowerCase() === name);
    },

    /** The host's figures for the mission this player is in; null without fresh ones. */
    sharedMission(missionType: string): SharedMission | null {
      for (const friend of nearFriends()) {
        const shared = missions.get(friend.key);
        if (!shared || now() - shared.at > MISSION_STALE_MS) continue;
        if (shared.message.missionType !== missionType || !squad.mayHost(friend.name)) continue;
        return { ...shared.message, from: friend.name };
      }
      return null;
    },
  };
}

export const squadShare = createSquadShare({ store: squadShareStore, createLink: createSquadLink });
