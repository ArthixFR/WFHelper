import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: {}, safeStorage: {}, utilityProcess: {} }));
vi.mock("../../services/logger", () => ({ withScope: () => ({ info: vi.fn(), warn: vi.fn() }) }));

import type { SquadShareState } from "../../config/shared/squadShareTypes";
import { formatFriendCode, parseFriendCode, publicKeyOfSeed } from "../../services/friendCode";
import type { LinkEvent } from "../../services/squadLinkNode";
import type { SharedHit, SquadMessage } from "../../services/squadProtocol";
import type { SharedMissionStats } from "../../services/missionStats";
import type { SharedArbiRun } from "../../services/sharedArbiRun";
import type { SharedPtRun } from "../../services/sharedPtRun";
import type { SharedPayout } from "../../services/squadPayout";
import { createSquadShare, type HitReport } from "../../services/squadShare";
import type { SquadShareConfig } from "../../services/squadShareStore";

const SEED = "11".repeat(32);
const BOSSIP = { key: publicKeyOfSeed(Buffer.alloc(32, 2)), name: "bossip" };
const KAI = { key: publicKeyOfSeed(Buffer.alloc(32, 3)), name: "Kai" };
const HIT: SharedHit = {
  base: 5e9,
  damageType: "DT_FIRE",
  sourceType: "TazronWeapon",
  target: "InfestedRunner1999Avatar211",
};
const FIGURES = {
  missionType: "MT_SURVIVAL",
  fighting: true,
  pace: { kills: 300, recentKpm: 240, averageKpm: 180 },
  arbitration: null,
};
const STATS = {
  durationSec: 300,
  kills: 412,
  curve: null,
  waves: [],
  steps: [],
  objectives: [],
  relics: [],
};
const MISSION: SquadMessage = { type: "mission", ...FIGURES };

const login = "17.783 Sys [Info]: Logged in ArthixFR";
const join = (host: string) =>
  `1.0 Net [Info]: JoinSquadSessionCallback. Session id=6a, host name=${host}`;
const add = (name: string, count: number) =>
  `2.0 Net [Info]: AddSquadMember: ${name}, mm=5f, squadCount=${count}`;
const LEAVE = "3.0 Net [Info]: MatchingService::LeaveSquad";

function setup(overrides: Partial<SquadShareConfig> = {}) {
  let saved: SquadShareConfig = {
    enabled: true,
    showFriendHits: true,
    playerName: null,
    seed: SEED,
    friends: [
      { ...BOSSIP, active: true },
      { ...KAI, active: true },
    ],
    ...overrides,
  };
  let emit: (event: LinkEvent) => void = () => {};
  const link = {
    start: vi.fn(),
    setFriends: vi.fn(),
    setWanted: vi.fn(),
    send: vi.fn(),
    test: vi.fn(async () => "connected" as const),
    stop: vi.fn(),
  };
  const share = createSquadShare({
    store: {
      load: () => saved,
      save: (config) => {
        saved = config;
      },
      newSeed: () => "22".repeat(32),
      canKeepSeed: () => true,
    },
    createLink: ({ onEvent }) => {
      emit = onEvent;
      return link;
    },
    now: () => Date.now(),
  });
  const onChange = vi.fn<(state: SquadShareState) => void>();
  const onHits = vi.fn<(report: HitReport) => void>();
  const onResult = vi.fn<(result: SharedMissionStats) => void>();
  const onArbitrationRun = vi.fn<(run: SharedArbiRun, from: string) => void>();
  const onPayout = vi.fn<(payout: SharedPayout, from: string) => void>();
  const onProfitTakerRun = vi.fn<(run: SharedPtRun, from: string, listed: boolean) => void>();
  const onRelicPlans = vi.fn();
  share.init({
    onChange,
    onHits,
    onResult,
    onPayout,
    onArbitrationRun,
    onProfitTakerRun,
    onRelicPlans,
  });
  const feed = (...lines: string[]) => lines.forEach((line) => share.onLines([line]));
  const connect = (friend: { key: string }) =>
    emit({ type: "status", key: friend.key, status: "connected" });
  const drop = (friend: { key: string }, status: "unreachable" | "offline" = "unreachable") =>
    emit({ type: "status", key: friend.key, status });
  const receive = (friend: { key: string }, message: SquadMessage) =>
    emit({ type: "message", key: friend.key, message });
  return {
    share,
    link,
    onChange,
    onHits,
    onResult,
    onPayout,
    onArbitrationRun,
    onProfitTakerRun,
    onRelicPlans,
    feed,
    connect,
    drop,
    receive,
    saved: () => saved,
  };
}

/** In a squad bossip hosts, with Kai, both linked. */
function inBossipsSquad() {
  const made = setup();
  made.feed(login, join("bossip"), add("ArthixFR", 1), add("bossip", 2), add("Kai", 3));
  made.connect(BOSSIP);
  made.connect(KAI);
  return made;
}

describe("sharing with friends", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("stays off the network until it is on and has a friend", () => {
    const off = setup({ enabled: false });
    expect(off.link.start).not.toHaveBeenCalled();
    expect(off.share.state().code).toBeNull();
    const alone = setup({ friends: [] });
    expect(alone.link.start).not.toHaveBeenCalled();
    alone.share.addFriend(formatFriendCode(BOSSIP));
    expect(alone.link.start).toHaveBeenCalledWith(SEED, [BOSSIP.key]);
    alone.share.removeFriend(BOSSIP.key);
    expect(alone.link.stop).toHaveBeenCalled();
  });

  it("makes its key when first turned on and puts it in the code with the name", () => {
    const { share, saved, feed } = setup({ enabled: false, seed: null, friends: [] });
    share.setEnabled(true);
    expect(saved().seed).toBe("22".repeat(32));
    expect(share.state().code).toBeNull();
    feed(login);
    expect(parseFriendCode(share.state().code ?? "")).toEqual({
      key: publicKeyOfSeed(Buffer.alloc(32, 0x22)),
      name: "ArthixFR",
    });
    expect(saved().playerName).toBe("ArthixFR");
  });

  it("refuses codes that are broken, its own, already there or for a name already there", () => {
    const { share, feed } = setup();
    feed(login);
    const error = (text: string) => {
      const result = share.addFriend(text);
      return result.ok ? null : result.error;
    };
    expect(error("nope")).toBe("invalid");
    expect(error(share.state().code!)).toBe("own-code");
    // Another key in the player's own name would be in every squad of theirs.
    const twin = { key: publicKeyOfSeed(Buffer.alloc(32, 8)), name: "arthixfr" };
    expect(error(formatFriendCode(twin))).toBe("own-code");
    expect(error(formatFriendCode(BOSSIP))).toBe("known");
    const impostor = { key: publicKeyOfSeed(Buffer.alloc(32, 9)), name: "BOSSIP" };
    expect(error(formatFriendCode(impostor))).toBe("name-taken");
    expect(share.state().friends).toHaveLength(2);
  });

  it("only links with friends in the squad", () => {
    const { link, feed, share } = setup();
    feed(login, join("bossip"), add("ArthixFR", 1), add("bossip", 2), add("Stranger", 3));
    expect(link.setWanted).toHaveBeenLastCalledWith([BOSSIP.key]);
    feed(LEAVE);
    expect(link.setWanted).toHaveBeenLastCalledWith([]);
    feed(add("bossip", 2));
    share.setFriendActive(BOSSIP.key, false);
    expect(link.setWanted).toHaveBeenLastCalledWith([]);
    expect(link.setFriends).toHaveBeenLastCalledWith([KAI.key]);
  });

  it("calls nobody from an earlier squad when it goes through the log so far", () => {
    const { share, link } = setup();
    link.setWanted.mockClear();
    const past = [login, join("bossip"), add("ArthixFR", 1), add("bossip", 2)];
    share.onLines([...past, LEAVE, add("ArthixFR", 1), add("Kai", 2)]);
    expect(link.setWanted.mock.calls).toEqual([[[KAI.key]]]);
    // The log of a closed game only gives the player's name.
    share.onLines(past, true);
    expect(link.setWanted).toHaveBeenLastCalledWith([]);
    expect(share.state().playerName).toBe("ArthixFR");
  });

  it("writes nothing down while it is off", () => {
    const { share, saved, onChange, feed } = setup({ enabled: false });
    feed(login, add("ArthixFR", 1), add("bossip", 2));
    expect(saved().playerName).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(share.state().playerName).toBe("ArthixFR");
  });

  it("takes the mission from the friend who hosts and from nobody else", () => {
    const { share, receive } = inBossipsSquad();
    receive(KAI, MISSION);
    expect(share.sharedMission("MT_SURVIVAL")).toBeNull();
    receive(BOSSIP, MISSION);
    expect(share.sharedMission("MT_SURVIVAL")).toMatchObject({
      from: "bossip",
      pace: FIGURES.pace,
    });
    expect(share.sharedMission("MT_DEFENSE")).toBeNull();
  });

  it("forgets the mission once it is over, old, or its host is gone", () => {
    const { share, receive, feed } = inBossipsSquad();
    receive(BOSSIP, MISSION);
    receive(BOSSIP, { type: "mission-over" });
    expect(share.sharedMission("MT_SURVIVAL")).toBeNull();
    receive(BOSSIP, MISSION);
    vi.advanceTimersByTime(10_001);
    expect(share.sharedMission("MT_SURVIVAL")).toBeNull();
    receive(BOSSIP, MISSION);
    feed(LEAVE);
    expect(share.sharedMission("MT_SURVIVAL")).toBeNull();
  });

  it("takes hits from any friend in the squad, in their own name", () => {
    const { share, receive, onHits, feed } = inBossipsSquad();
    receive(KAI, { type: "hits", hits: [HIT] });
    expect(onHits).toHaveBeenCalledWith({
      from: "Kai",
      player: "Kai",
      mine: false,
      friend: true,
      hits: [HIT],
    });
    share.setShowFriendHits(false);
    receive(KAI, { type: "hits", hits: [HIT] });
    share.setShowFriendHits(true);
    feed(LEAVE);
    receive(KAI, { type: "hits", hits: [HIT] });
    expect(onHits).toHaveBeenCalledTimes(1);
  });

  it("counts a player's hits from one place: their app while it is linked", () => {
    const { share, connect, feed } = setup();
    feed(login, add("ArthixFR", 1), add("bossip", 2));
    expect(share.sendsOwnHits("bossip")).toBe(false);
    connect(BOSSIP);
    expect(share.sendsOwnHits("Bossip")).toBe(true);
    expect(share.sendsOwnHits("Stranger")).toBe(false);
  });

  it("sends its hits together to every linked friend in the squad", () => {
    const { share, link } = inBossipsSquad();
    for (let i = 0; i < 25; i++) share.publishHit(HIT);
    vi.advanceTimersByTime(250);
    const sizes = link.send.mock.calls.map(([key, message]) => [key, message.hits.length]);
    expect(sizes).toEqual([
      [BOSSIP.key, 20],
      [BOSSIP.key, 5],
      [KAI.key, 20],
      [KAI.key, 5],
    ]);
  });

  it("keeps the host's figures on screen while the link comes back", () => {
    const { share, receive, drop, connect } = inBossipsSquad();
    receive(BOSSIP, MISSION);
    drop(BOSSIP);
    vi.advanceTimersByTime(5_000);
    expect(share.sharedMission("MT_SURVIVAL")).toMatchObject({ from: "bossip" });
    // Without new ones they go: a frozen pace is worse than none.
    vi.advanceTimersByTime(5_001);
    expect(share.sharedMission("MT_SURVIVAL")).toBeNull();
    connect(BOSSIP);
    receive(BOSSIP, MISSION);
    expect(share.sharedMission("MT_SURVIVAL")).toMatchObject({ from: "bossip" });
  });

  it("holds its hits for a friend between two links", () => {
    const { share, link, drop, connect } = inBossipsSquad();
    drop(BOSSIP);
    share.publishHit(HIT);
    vi.advanceTimersByTime(1_000);
    expect(link.send.mock.calls.map(([key]) => key)).toEqual([KAI.key]);
    // Theirs are on the way too, so the host's log still must not count them.
    expect(share.sendsOwnHits("bossip")).toBe(true);
    connect(BOSSIP);
    expect(link.send).toHaveBeenLastCalledWith(BOSSIP.key, { type: "hits", hits: [HIT] });
    expect(link.send).toHaveBeenCalledTimes(2);
  });

  it("lets go of a friend whose link stays down or whose app is gone", () => {
    const { share, link, drop, connect } = inBossipsSquad();
    drop(BOSSIP);
    share.publishHit(HIT);
    vi.advanceTimersByTime(30_001);
    expect(share.sendsOwnHits("bossip")).toBe(false);
    connect(BOSSIP);
    drop(KAI);
    drop(KAI, "offline");
    expect(share.sendsOwnHits("Kai")).toBe(false);
    expect(link.send.mock.calls.map(([key]) => key)).toEqual([KAI.key]);
  });

  it("passes on a teammate's hits under their name, apart from its own", () => {
    const { share, link, connect, feed } = setup();
    feed(login, add("ArthixFR", 1), add("bossip", 2));
    connect(BOSSIP);
    share.publishHit(HIT);
    share.publishHit(HIT, "bossip");
    vi.advanceTimersByTime(250);
    expect(link.send.mock.calls.map(([, message]) => message)).toEqual([
      { type: "hits", hits: [HIT] },
      { type: "squad-hits", player: "bossip", hits: [HIT] },
    ]);
  });

  it("takes a teammate's hits from the host alone, about anyone in the squad", () => {
    const { share, receive, onHits, feed } = inBossipsSquad();
    feed(add("Oxysifyy", 4));
    const about = (player: string): SquadMessage => ({ type: "squad-hits", player, hits: [HIT] });
    receive(KAI, about("ArthixFR"));
    receive(BOSSIP, about("Stranger"));
    expect(onHits).not.toHaveBeenCalled();
    receive(BOSSIP, about("ArthixFR"));
    receive(BOSSIP, about("Kai"));
    receive(BOSSIP, about("Oxysifyy"));
    // That setting is about friends; the card has its own for the rest of the squad.
    share.setShowFriendHits(false);
    receive(BOSSIP, about("Kai"));
    receive(BOSSIP, about("Oxysifyy"));
    expect(
      onHits.mock.calls.map(([{ from, player, mine, friend }]) => [from, player, mine, friend]),
    ).toEqual([
      ["bossip", "ArthixFR", true, false],
      ["bossip", "Kai", false, true],
      ["bossip", "Oxysifyy", false, false],
      ["bossip", "Oxysifyy", false, false],
    ]);
  });

  it("does not send a name a friend's app would refuse", () => {
    const { share, link } = inBossipsSquad();
    share.publishHit(HIT, "na/me");
    vi.advanceTimersByTime(250);
    expect(link.send).not.toHaveBeenCalled();
  });

  it("says once that its own mission is over", () => {
    const { share, link, connect, feed } = setup();
    feed(login, add("ArthixFR", 1), add("bossip", 2));
    connect(BOSSIP);
    share.publishMission(null);
    expect(link.send).not.toHaveBeenCalled();
    share.publishMission(FIGURES);
    share.publishMission(null);
    share.publishMission(null);
    expect(link.send.mock.calls).toEqual([
      [BOSSIP.key, MISSION],
      [BOSSIP.key, { type: "mission-over" }],
    ]);
  });

  it("sends a finished mission to its friends, late to one between two links", () => {
    const { share, link, drop, connect } = inBossipsSquad();
    drop(BOSSIP);
    const relics = [{ item: null, openedAfterSec: 12 }];
    const endedAt = Date.now() - 2_000;
    share.publishResult({ missionType: "MT_DEFENSE", endedAt, stats: { ...STATS, relics } });
    const sent = (endedAgoSec: number) => ({
      type: "result",
      missionType: "MT_DEFENSE",
      endedAgoSec,
      stats: STATS,
    });
    expect(link.send.mock.calls).toEqual([[KAI.key, sent(2)]]);
    vi.advanceTimersByTime(3_000);
    connect(BOSSIP);
    connect(KAI);
    expect(link.send.mock.calls.slice(1)).toEqual([[BOSSIP.key, sent(5)]]);
  });

  it("takes a finished mission from the host alone, on this PC's clock", () => {
    const { receive, onResult } = inBossipsSquad();
    const message: SquadMessage = {
      type: "result",
      missionType: "MT_DEFENSE",
      endedAgoSec: 3,
      stats: STATS,
    };
    receive(KAI, message);
    expect(onResult).not.toHaveBeenCalled();
    receive(BOSSIP, message);
    expect(onResult).toHaveBeenCalledWith({
      missionType: "MT_DEFENSE",
      endedAt: Date.now() - 3_000,
      stats: STATS,
      from: "bossip",
    });
  });

  it("passes payouts on while linked, and takes them from the host alone", () => {
    const payout: SharedPayout = {
      missionType: "MT_ARTIFACT",
      completed: 2,
      finished: "B",
      next: "C",
      nextMilestone: { unit: "round", value: 3 },
      conduits: 3,
      nextByConduits: ["A", "B", "B", "C"],
    };
    const { share, link, drop, receive, onPayout } = inBossipsSquad();
    drop(KAI);
    share.publishPayout(payout);
    expect(link.send.mock.calls).toEqual([[BOSSIP.key, { type: "payout", payout }]]);
    receive(KAI, { type: "payout", payout });
    expect(onPayout).not.toHaveBeenCalled();
    receive(BOSSIP, { type: "payout", payout });
    expect(onPayout).toHaveBeenCalledWith(payout, "bossip");
  });

  it("shares a finished arbitration beside the mission's result, from the host alone", () => {
    const run: SharedArbiRun = {
      missionType: "defense",
      missionTypeRaw: "MT_DEFENSE",
      solNode: "SolNode149",
      durationSec: 612,
      rotations: 3,
      drones: 21,
      totalEnemies: 480,
      stats: null,
    };
    const { share, link, drop, connect, receive, onArbitrationRun } = inBossipsSquad();
    drop(KAI);
    share.publishResult({ missionType: "MT_DEFENSE", endedAt: Date.now(), stats: STATS });
    share.publishArbitrationRun(run);
    const kinds = () => link.send.mock.calls.map(([key, { type }]) => [key, type]);
    expect(kinds()).toEqual([
      [BOSSIP.key, "result"],
      [BOSSIP.key, "arbitration-run"],
    ]);
    connect(KAI);
    expect(kinds().slice(2)).toEqual([
      [KAI.key, "result"],
      [KAI.key, "arbitration-run"],
    ]);
    receive(KAI, { type: "arbitration-run", run });
    expect(onArbitrationRun).not.toHaveBeenCalled();
    receive(BOSSIP, { type: "arbitration-run", run });
    expect(onArbitrationRun).toHaveBeenCalledWith(run, "bossip");
  });

  it("shares a Profit-Taker run and tells whether the host had this player in it", () => {
    const run: SharedPtRun = {
      durationSec: 113,
      flightSec: 30,
      shieldSec: 20,
      legSec: 30,
      bodySec: 20,
      pylonSec: 13,
      phases: [],
      players: ["bossip", "arthixfr"],
      complete: true,
      bugged: false,
      aborted: false,
      endReason: "completed",
    };
    const { share, link, receive, onProfitTakerRun } = inBossipsSquad();
    share.publishProfitTakerRun(run);
    expect(link.send.mock.calls.map(([, { type }]) => type)).toEqual([
      "profit-taker-run",
      "profit-taker-run",
    ]);
    receive(KAI, { type: "profit-taker-run", run });
    receive(BOSSIP, { type: "profit-taker-run", run });
    receive(BOSSIP, { type: "profit-taker-run", run: { ...run, players: ["bossip"] } });
    expect(onProfitTakerRun.mock.calls.map(([, from, listed]) => [from, listed])).toEqual([
      ["bossip", true],
      ["bossip", false],
    ]);
  });

  it("keeps every linked friend's copy of the relic plan as it stands", () => {
    const { share, link, connect, drop } = inBossipsSquad();
    const plan = { parts: [{ item: "/Lotus/Part", need: 1 }], relics: [] };
    const sent = () => link.send.mock.calls.filter(([, { type }]) => type === "relic-plan");
    share.publishRelicPlan(null);
    expect(sent()).toEqual([]);
    share.publishRelicPlan(plan);
    share.publishRelicPlan({ ...plan });
    expect(sent().map(([key]) => key)).toEqual([BOSSIP.key, KAI.key]);
    // Their app may have started over in between.
    drop(KAI);
    connect(KAI);
    expect(sent()).toHaveLength(3);
    expect(sent()[2]).toEqual([KAI.key, { type: "relic-plan", plan }]);
    share.publishRelicPlan(null);
    expect(sent().slice(3)).toEqual([
      [BOSSIP.key, { type: "relic-plan", plan: null }],
      [KAI.key, { type: "relic-plan", plan: null }],
    ]);
  });

  it("shows a friend's relic plan while they are in the squad, host or not", () => {
    const { share, receive, feed, onRelicPlans, drop } = inBossipsSquad();
    const plan = { parts: [], relics: [{ relic: "/Lotus/Relic", count: 2 }] };
    receive(KAI, { type: "relic-plan", plan });
    expect(onRelicPlans).toHaveBeenCalled();
    expect(share.friendRelicPlans()).toEqual([{ name: "Kai", plan }]);
    receive(KAI, { type: "relic-plan", plan: null });
    expect(share.friendRelicPlans()).toEqual([]);
    receive(KAI, { type: "relic-plan", plan });
    drop(KAI, "offline");
    expect(share.friendRelicPlans()).toEqual([]);
    receive(BOSSIP, { type: "relic-plan", plan });
    expect(share.friendRelicPlans()).toHaveLength(1);
    feed(LEAVE);
    expect(share.friendRelicPlans()).toEqual([]);
  });

  it("sends nothing once it is turned off", () => {
    const { share, link } = inBossipsSquad();
    share.setEnabled(false);
    share.publishMission(FIGURES);
    share.publishHit(HIT);
    vi.advanceTimersByTime(1_000);
    expect(link.stop).toHaveBeenCalled();
    expect(link.send).not.toHaveBeenCalled();
    expect(share.state().friends.map(({ status }) => status)).toEqual(["idle", "idle"]);
  });
});
