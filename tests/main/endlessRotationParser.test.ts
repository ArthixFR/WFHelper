import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  createDbwinEchoGate,
  createEndlessRotationParser,
  disruptionRotation,
  rotationForPayout,
  type EndlessParserEvent,
  type EndlessRotationEvent,
} from "../../services/endlessRotationParser";

const FIXTURES = path.resolve(__dirname, "../fixtures/arbi");

function feed(lines: string[], nowSec?: () => number): EndlessParserEvent[] {
  const parser = createEndlessRotationParser(nowSec ? { nowSec } : {});
  return lines.flatMap((line) => parser.feedLine(line));
}

function fixtureLines(name: string): string[] {
  return fs.readFileSync(path.join(FIXTURES, name), "utf8").split(/\r?\n/);
}

function payouts(events: EndlessParserEvent[]): EndlessRotationEvent[] {
  return events.filter((e): e is EndlessRotationEvent => e.type === "rotation-complete");
}

const missionLine = (ts: number, name: string) =>
  `${ts.toFixed(3)} Script [Info]: ThemedSquadOverlay.lua: Mission name: ${name}`;
const syncLine = (ts: number, mt: string, node: string) =>
  `${ts.toFixed(3)} Sys [Info]: SyncAutoPopulatedConsumables for mission ${mt} with location ${node}`;
const defenseReward = (ts: number) =>
  `${ts.toFixed(3)} Sys [Info]: Created /Lotus/Interface/DefenseReward.swf`;
const survivalUi = (ts: number) =>
  `${ts.toFixed(3)} Sys [Info]: Created /Lotus/Interface/SurvivalReward.swf`;
// Real lines from a 2 h Circulus survival: the host's payout count, then the
// rotation the reward screen paid (0 = A).
const survivalHost = (ts: number, n: number) =>
  `${ts.toFixed(3)} Script [Info]: SurvivalMission.lua: Survival: Gave reward tier ${n} at ${n * 300}.25`;
const rewardTier = (ts: number, tier: number, script = "SurvivalReward") =>
  `${ts.toFixed(3)} Script [Info]: ${script}.lua: RewardUtilities: Gave reward tier ${tier}`;
const eom = (ts: number) => `${ts.toFixed(3)} Sys [Info]: EOM missionLocationUnlocked=1`;
const disruption = (ts: number, text: string) =>
  `${ts.toFixed(3)} Script [Info]: SentientArtifactMission.lua: Disruption: ${text}`;

describe("rotation tables", () => {
  it("follows A, A, B, C and starts over", () => {
    const seq = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(rotationForPayout);
    expect(seq.join("")).toBe("AABCAABCA");
  });

  it("reads disruption rotations from the round and the conduits defended", () => {
    const grid = [1, 2, 3, 4, 7].map((round) =>
      [1, 2, 3, 4].map((conduits) => disruptionRotation(round, conduits)).join(""),
    );
    expect(grid).toEqual(["AAAB", "AABB", "ABBC", "BBCC", "BBCC"]);
  });
});

describe("parser on real EE.log extracts", () => {
  it("reads an arbitration survival: node, type and the 5 minute payout", () => {
    const events = feed(fixtureLines("mot-survival-ee.log"));
    expect(events.slice(0, 3)).toEqual([
      { type: "mission-start", missionName: "Mot (Void) - Arbitration", nodeId: "SolNode409" },
      { type: "mission-type", kind: "survival", missionTypeRaw: "MT_SURVIVAL" },
      {
        type: "mission-ready",
        kind: "survival",
        missionTypeRaw: "MT_SURVIVAL",
        nodeId: "SolNode409",
        missionName: "Mot (Void) - Arbitration",
        arbitration: true,
      },
    ]);
    const paid = payouts(events);
    // The host count and the reward screen's tier name the same payout.
    expect(paid).toHaveLength(1);
    expect(paid[0]).toMatchObject({
      kind: "survival",
      arbitration: true,
      completed: 1,
      finished: "A",
      next: "A",
      nextMilestone: { unit: "minute", value: 10 },
      trigger: "survival-tier",
    });
    expect(events.at(-1)).toEqual({ type: "mission-end", reason: "mission-end" });
  });

  it("pays a tau survival host from the reward screen, its only payout line", () => {
    const events = feed(fixtureLines("ooid-tau-survival-host-ee.log"));
    expect(events).toContainEqual(
      expect.objectContaining({ type: "mission-ready", kind: "survival", nodeId: "TauNode152" }),
    );
    const paid = payouts(events);
    // The SurvivalReward screens and EndOfMatch tiers in between pay nothing.
    expect(paid.map((p) => [p.completed, p.finished, p.next, p.trigger])).toEqual([
      [1, "A", "A", "defense-reward-ui"],
      [2, "A", "B", "defense-reward-ui"],
      [3, "B", "C", "defense-reward-ui"],
      [4, "C", "A", "defense-reward-ui"],
    ]);
    expect(events.at(-1)).toEqual({ type: "mission-end", reason: "mission-end" });
  });

  it("counts defense payouts from the reward screen and learns the waves per rotation", () => {
    const paid = payouts(feed(fixtureLines("stoefler-defense-ee.log")));
    expect(paid.map((p) => [p.completed, p.finished, p.next])).toEqual([
      [1, "A", "A"],
      [2, "A", "B"],
    ]);
    expect(paid[0].nextMilestone).toEqual({ unit: "wave", value: 6 });
    expect(paid[1].nextMilestone).toEqual({ unit: "wave", value: 9 });
  });

  it("ignores the survival reward UI an interception also creates", () => {
    const paid = payouts(feed(fixtureLines("rhea-interception-ee.log")));
    expect(paid).toHaveLength(1);
    expect(paid[0]).toMatchObject({
      kind: "interception",
      nodeId: "SolNode18",
      trigger: "defense-reward-ui",
      nextMilestone: { unit: "round", value: 2 },
    });
  });

  it("ends the mission on a confirmed abort and readies the next one, whatever its mode", () => {
    const events = feed(fixtureLines("oestrus-abort-ee.log"));
    expect(events).toContainEqual({ type: "mission-end", reason: "aborted" });
    expect(events.at(-1)).toEqual({
      type: "mission-ready",
      kind: "other",
      missionTypeRaw: "MT_CAPTURE",
      nodeId: "SolNode162",
      missionName: "Isos (Eris)",
      arbitration: false,
    });
  });
});

describe("parser on synthetic lines", () => {
  it("takes no survival payout from the reward UI alone, which the game creates all the time", () => {
    const lines = [
      missionLine(10, "Hydron (Sedna)"),
      syncLine(14, "MT_SURVIVAL", "SolNode1"),
      survivalUi(60),
      survivalUi(250),
    ];
    expect(payouts(feed(lines))).toEqual([]);
  });

  it("walks a host survival through A, A, B, C", () => {
    const lines = [
      missionLine(10, "Hydron (Sedna)"),
      syncLine(14, "MT_SURVIVAL", "SolNode1"),
      ...[1, 2, 3, 4, 5].flatMap((n) => [
        survivalHost(20 + n * 300, n),
        rewardTier(20 + n * 300, [0, 0, 1, 2, 0][n - 1]),
      ]),
    ];
    const paid = payouts(feed(lines));
    expect(paid.map((p) => p.finished).join("")).toBe("AABCA");
    expect(paid.map((p) => p.completed)).toEqual([1, 2, 3, 4, 5]);
  });

  it("takes a survival's count line and the reward screen after it as one payout", () => {
    const lines = [
      missionLine(10, "Ooid (Perita)"),
      syncLine(14, "MT_SURVIVAL", "TauNode152"),
      ...[1, 2, 3].flatMap((n) => [
        survivalHost(20 + n * 235, n),
        rewardTier(20 + n * 235, [0, 0, 1][n - 1]),
        defenseReward(21.5 + n * 235),
      ]),
    ];
    const paid = payouts(feed(lines));
    expect(paid.map((p) => [p.completed, p.finished, p.trigger])).toEqual([
      [1, "A", "survival-tier"],
      [2, "A", "survival-tier"],
      [3, "B", "survival-tier"],
    ]);
  });

  it("follows the reward screen's rotation on a client joining mid-mission", () => {
    const lines = [
      `5.000 Sys [Info]: Client loaded {"name":"SolNode1_Hard"} with MissionInfo:`,
      `6.000 Game [Info]: OnStateStarted, mission type=MT_SURVIVAL`,
      rewardTier(300, 1),
    ];
    const paid = payouts(feed(lines));
    expect(paid).toHaveLength(1);
    // Counted as the first payout, but the game said B: C comes next.
    expect(paid[0]).toMatchObject({ nodeId: "SolNode1", finished: "B", next: "C" });
  });

  it("pays disruption rounds by the wiki table, not the endless cycle", () => {
    const lines = [
      missionLine(10, "Ur (Uranus)"),
      syncLine(12, "MT_ARTIFACT", "ClanNode16"),
      disruption(20, "State change: ARTIFACT_ROUND"),
      survivalUi(60),
      disruption(118, "State change: ARTIFACT_ROUND_DONE"),
      disruption(118, "Total artifacts complete this round: 4"),
      disruption(140, "State change: ARTIFACT_ROUND"),
      disruption(200, "Completed defense for artifact 2"),
      disruption(230, "Completed defense for artifact 4"),
      disruption(260, "State change: ARTIFACT_ROUND_DONE"),
      disruption(260, "Total artifacts complete this round: 2"),
    ];
    const paid = payouts(feed(lines));
    expect(
      paid.map((p) => [p.completed, p.conduits, p.finished, p.nextByConduits?.join("")]),
    ).toEqual([
      [1, 4, "B", "AABB"],
      [2, 2, "A", "ABBC"],
    ]);
    expect(paid[1].nextMilestone).toEqual({ unit: "round", value: 3 });
  });

  it("settles a disruption round from the conduits seen when the count line is missing", () => {
    const lines = [
      missionLine(10, "Ur (Uranus)"),
      syncLine(12, "MT_ARTIFACT", "ClanNode16"),
      disruption(20, "State change: ARTIFACT_ROUND"),
      disruption(50, "Completed defense for artifact 1"),
      disruption(70, "Completed defense for artifact 3"),
      disruption(90, "Completed defense for artifact 2"),
      disruption(118, "State change: ARTIFACT_ROUND_DONE"),
      disruption(140, "State change: ARTIFACT_ROUND"),
    ];
    const paid = payouts(feed(lines));
    expect(paid).toHaveLength(1);
    expect(paid[0]).toMatchObject({ conduits: 3, finished: "A", trigger: "disruption-next-round" });
  });

  it("counts a client's disruption rounds from the reward line alone", () => {
    // Real client log: ModeState numbers and the reward line, no state changes.
    const mode = (ts: number, n: number) =>
      `${ts.toFixed(3)} Script [Info]: SentientArtifactMission.lua: ModeState = ${n} (ModeState)`;
    const reward = (ts: number) => disruption(ts, "Endless mission reward given (client)");
    const lines = [
      missionLine(3271, "Ur (Uranus) - ROUTE DE L'ACIER"),
      syncLine(3277, "MT_ARTIFACT", "ClanNode16"),
      mode(3310.333, 3),
      mode(3429.398, 6),
      reward(3429.399),
      mode(3449.393, 3),
      mode(3547.497, 6),
      reward(3547.498),
      mode(3567.499, 3),
      mode(3638.388, 5),
      reward(3638.389),
      mode(3639.73, 6),
    ];
    const paid = payouts(feed(lines));
    expect(
      paid.map((p) => [p.completed, p.conduits, p.finished, p.nextByConduits?.join("")]),
    ).toEqual([
      [1, null, null, "AABB"],
      [2, null, null, "ABBC"],
      [3, null, null, "BBCC"],
    ]);
    expect(paid[2].nextMilestone).toEqual({ unit: "round", value: 4 });
  });

  it("keeps the round count when a disruption client becomes the host", () => {
    const lines = [
      missionLine(10, "Ur (Uranus)"),
      syncLine(12, "MT_ARTIFACT", "ClanNode16"),
      disruption(118, "Endless mission reward given (client)"),
      disruption(140, "State change: ARTIFACT_ROUND"),
      disruption(260, "State change: ARTIFACT_ROUND_DONE"),
      disruption(260, "Total artifacts complete this round: 4"),
      disruption(260.1, "Endless mission reward given (client)"),
    ];
    expect(payouts(feed(lines)).map((p) => [p.completed, p.conduits, p.finished])).toEqual([
      [1, null, null],
      [2, 4, "B"],
    ]);
  });

  it("pays an arbitration disruption every other round", () => {
    const round = (start: number) => [
      disruption(start, "State change: ARTIFACT_ROUND"),
      disruption(start + 60, "State change: ARTIFACT_ROUND_DONE"),
      disruption(start + 60, "Total artifacts complete this round: 4"),
    ];
    const lines = [
      missionLine(10, "Xini (Eris) - Arbitration"),
      syncLine(12, "MT_ARTIFACT", "SolNode175"),
      ...round(20),
      ...round(100),
      ...round(180),
      ...round(260),
    ];
    const paid = payouts(feed(lines));
    expect(paid.map((p) => [p.completed, p.finished, p.conduits])).toEqual([
      [1, "A", null],
      [2, "A", null],
    ]);
  });

  it("pays each excavator even when two finish seconds apart", () => {
    const done = (ts: number) =>
      `${ts.toFixed(3)} Script [Info]: ExcavationMission.lua: Excavator 2 extraction complete`;
    const lines = [
      missionLine(10, "Hepit (Void)"),
      syncLine(12, "MT_EXCAVATE", "SolNode3"),
      `30.000 Script [Info]: ExcavationMission.lua: Excavator deployed`,
      done(100),
      done(105),
      done(105.5),
    ];
    const events = feed(lines);
    const paid = payouts(events);
    expect(paid.map((p) => p.finished)).toEqual(["A", "A"]);
    expect(paid[1].nextMilestone).toEqual({ unit: "excavator", value: 3 });
    // Lines that name an excavation script but match no marker are kept for diagnosis.
    expect(events).toContainEqual({
      type: "diagnostic",
      message: "30.000 Script [Info]: ExcavationMission.lua: Excavator deployed",
    });
  });

  it("readies every mission with a node, and pays others only on the game's own tier line", () => {
    const lines = [
      missionLine(10, "Apollo (Lua)"),
      syncLine(12, "MT_EXTERMINATION", "SolNode4"),
      defenseReward(50),
      survivalUi(80),
      rewardTier(90, 2, "EndOfMatch"),
    ];
    const events = feed(lines);
    expect(events).toContainEqual(
      expect.objectContaining({ type: "mission-ready", kind: "other", nodeId: "SolNode4" }),
    );
    expect(payouts(events)).toEqual([]);

    const spy = feed([
      missionLine(10, "Umbriel (Uranus)"),
      syncLine(12, "MT_INTEL", "SolNode64"),
      rewardTier(300, 1, "SpyReward"),
    ]);
    expect(payouts(spy)[0]).toMatchObject({ kind: "other", finished: "B", trigger: "reward-tier" });
  });

  it("starts a mission from the consumables line when no mission name was logged", () => {
    const events = feed([syncLine(12, "MT_DEFENSE", "SolNode64"), defenseReward(100)]);
    expect(events.map((e) => e.type)).toEqual([
      "mission-start",
      "mission-type",
      "mission-ready",
      "rotation-complete",
    ]);
    // Hubs and free roam carry no node id and start nothing.
    expect(feed([syncLine(12, "MT_PVP", "CetusHub4")])).toEqual([]);
  });

  it("readies a railjack mission from its CrewBattleNode sector", () => {
    const events = feed([
      "33825.734 Script [Info]: ThemedSquadOverlay.lua: Pending mission: CrewBattleNode503",
      missionLine(34170.25, "Écho Bifrost (Proxima de Vénus)"),
      syncLine(34173.758, "MT_RAILJACK", "CrewBattleNode503"),
    ]);
    expect(events.at(-1)).toMatchObject({
      type: "mission-ready",
      kind: "other",
      missionTypeRaw: "MT_RAILJACK",
      nodeId: "CrewBattleNode503",
    });
  });

  it("forgets the mission after the end screen", () => {
    const lines = [
      missionLine(10, "Hydron (Sedna)"),
      syncLine(14, "MT_DEFENSE", "SolNode5"),
      eom(50),
      defenseReward(60),
    ];
    expect(payouts(feed(lines))).toEqual([]);
  });

  it("debounces unstamped lines on the wall clock", () => {
    let now = 1000;
    const parser = createEndlessRotationParser({ nowSec: () => now });
    parser.feedLine("Script [Info]: ThemedSquadOverlay.lua: Mission name: Hydron (Sedna)");
    parser.feedLine(
      "Sys [Info]: SyncAutoPopulatedConsumables for mission MT_DEFENSE with location SolNode5",
    );
    const reward = "Sys [Info]: Created /Lotus/Interface/DefenseReward.swf";
    expect(parser.feedLine(reward)[0]?.type).toBe("rotation-complete");
    now += 5;
    expect(parser.feedLine(reward)).toEqual([]);
    now += 60;
    expect(parser.feedLine(reward)[0]).toMatchObject({ completed: 2 });
  });
});

describe("createDbwinEchoGate", () => {
  it("drops the file copy of a DBWIN line and keeps lines DBWIN never forwarded", () => {
    let now = 0;
    const accept = createDbwinEchoGate(() => now, 60_000);
    const line = "100.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: Ur (Uranus)";
    expect(accept(line, "dbwin")).toBe(true);
    now = 20_000;
    expect(accept(line, "file")).toBe(false);
    // The prefilter let this one through only via the file.
    expect(accept("101.000 Script [Info]: WaveDefend.lua: Starting wave 2", "file")).toBe(true);
    // Each DBWIN copy pairs with one file copy only.
    expect(accept(line, "file")).toBe(true);
  });

  it("pairs copies whether or not DBWIN carried the uptime stamp", () => {
    let now = 0;
    const accept = createDbwinEchoGate(() => now, 60_000);
    expect(accept("Sys [Info]: Created /Lotus/Interface/DefenseReward.swf", "dbwin")).toBe(true);
    now = 15_000;
    expect(accept("356.940 Sys [Info]: Created /Lotus/Interface/DefenseReward.swf", "file")).toBe(
      false,
    );
    now = 200_000;
    expect(accept("356.940 Sys [Info]: Created /Lotus/Interface/DefenseReward.swf", "file")).toBe(
      true,
    );
  });
});
