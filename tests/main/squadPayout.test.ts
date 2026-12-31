import { describe, expect, it } from "vitest";

import {
  createEndlessRotationParser,
  type EndlessRotationEvent,
  type MissionReadyEvent,
} from "../../services/endlessRotationParser";
import { createPayoutMerger, payoutToShare, type SharedPayout } from "../../services/squadPayout";
import { decodeMessage, encodeMessage } from "../../services/squadProtocol";

const mission = (name: string) =>
  `10.000 Script [Info]: ThemedSquadOverlay.lua: Mission name: ${name}`;
const sync = (type: string, node: string) =>
  `12.000 Sys [Info]: SyncAutoPopulatedConsumables for mission ${type} with location ${node}`;
const disruption = (ts: number, text: string) =>
  `${ts.toFixed(3)} Script [Info]: SentientArtifactMission.lua: Disruption: ${text}`;
const round = (start: number, conduits: number) => [
  disruption(start, "State change: ARTIFACT_ROUND"),
  disruption(start + 60, "State change: ARTIFACT_ROUND_DONE"),
  disruption(start + 60, `Total artifacts complete this round: ${conduits}`),
];
const clientReward = (ts: number) => disruption(ts, "Endless mission reward given (client)");
const wave = (ts: number, n: number) =>
  `${ts.toFixed(3)} Script [Info]: WaveDefend.lua: Defense wave: ${n}`;
const defenseReward = (ts: number) =>
  `${ts.toFixed(3)} Sys [Info]: Created /Lotus/Interface/DefenseReward.swf`;

function read(lines: string[]) {
  const parser = createEndlessRotationParser();
  const events = lines.flatMap((line) => parser.feedLine(line));
  return {
    ready: events.find((event): event is MissionReadyEvent => event.type === "mission-ready")!,
    paid: events.filter(
      (event): event is EndlessRotationEvent => event.type === "rotation-complete",
    ),
  };
}

const UR = [mission("Ur (Uranus)"), sync("MT_ARTIFACT", "ClanNode16")];
const XINI = [mission("Xini (Eris) - Arbitration"), sync("MT_ARTIFACT", "SolNode175")];
const HYDRON = [mission("Hydron (Sedna)"), sync("MT_DEFENSE", "SolNode195")];

function shareOf(lines: string[]): SharedPayout {
  const payout = read(lines).paid.map(payoutToShare).at(-1);
  const message = { type: "payout" as const, payout: payout! };
  // As it arrives, after the trip.
  const decoded = decodeMessage(encodeMessage(message));
  expect(decoded).toEqual(message);
  return payout!;
}

describe("payouts a host shares", () => {
  it("are those a client's log is short of", () => {
    expect(shareOf([...UR, ...round(20, 4)])).toMatchObject({ finished: "B", conduits: 4 });
    expect(
      shareOf([...HYDRON, wave(20, 1), wave(40, 2), wave(60, 3), defenseReward(80)]),
    ).toMatchObject({ finished: "A", nextMilestone: { unit: "wave", value: 6 } });
    // A client knows as much of a survival, and has nothing to add to the other two.
    const survival = [mission("Mot (Void)"), sync("MT_SURVIVAL", "SolNode409")];
    const paid = `300.000 Script [Info]: SurvivalReward.lua: RewardUtilities: Gave reward tier 0`;
    for (const lines of [
      [...survival, paid],
      [...UR, clientReward(80)],
      [...HYDRON, defenseReward(80)],
    ]) {
      expect(read(lines).paid.map(payoutToShare)).toEqual([null]);
    }
  });

  it("are refused with anything out of place", () => {
    const payout = shareOf([...UR, ...round(20, 4)]);
    for (const change of [
      { finished: "D" },
      { next: null },
      { conduits: 9 },
      { nextByConduits: ["A", "Z"] },
      { nextMilestone: { unit: "boss", value: 1 } },
      { missionType: "raid" },
    ]) {
      const message = { type: "payout", payout: { ...payout, ...change } };
      expect(decodeMessage(Buffer.from(JSON.stringify(message)))).toBeNull();
    }
  });
});

describe("a host's payout on a client's card", () => {
  function client(lines: string[]) {
    const clock = { t: 1_000_000 };
    const merger = createPayoutMerger(() => clock.t);
    const { ready, paid } = read(lines);
    merger.reset(ready);
    return { merger, clock, own: paid[0]! };
  }

  it("completes the card the client's own log brought up", () => {
    const { merger, clock, own } = client([...UR, clientReward(80)]);
    expect(own.finished).toBeNull();
    expect(merger.own(own)).toBe(true);
    clock.t += 700;
    const shared = merger.shared(shareOf([...UR, ...round(20, 3)]), "bossip");
    expect(shared).toMatchObject({
      completes: true,
      event: { nodeId: "ClanNode16", finished: "A", conduits: 3, via: "bossip" },
    });
  });

  it("is not followed by a second card when it comes first", () => {
    const { merger, clock, own } = client([...UR, clientReward(80)]);
    expect(merger.shared(shareOf([...UR, ...round(20, 3)]), "bossip")?.completes).toBe(false);
    clock.t += 2_000;
    expect(merger.own(own)).toBe(false);
    // The next round, minutes later, stands on its own again.
    clock.t += 120_000;
    expect(merger.own(own)).toBe(true);
  });

  it("brings up the card of an arbitration disruption, where the client's log has none", () => {
    const { merger } = client([...XINI, clientReward(80), clientReward(200)]);
    const payout = shareOf([...XINI, ...round(20, 4), ...round(100, 4)]);
    expect(merger.shared(payout, "bossip")).toMatchObject({
      completes: false,
      event: { arbitration: true, missionName: "Xini (Eris) - Arbitration", completed: 1 },
    });
  });

  it("is left out of another mission, and after the end of this one", () => {
    const { merger } = client([...HYDRON, defenseReward(80)]);
    const payout = shareOf([...UR, ...round(20, 4)]);
    expect(merger.shared(payout, "bossip")).toBeNull();
    merger.reset();
    expect(merger.shared({ ...payout, missionType: "MT_DEFENSE" }, "bossip")).toBeNull();
  });
});
