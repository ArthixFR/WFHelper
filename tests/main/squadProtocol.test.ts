import { describe, expect, it } from "vitest";

import { DAMAGE_CAP } from "../../config/shared/damageCapTypes";
import {
  decodeMessage,
  encodeMessage,
  MAX_HITS_PER_MESSAGE,
  MAX_MESSAGE_BYTES,
  toSharedHit,
  type MissionMessage,
  type ResultMessage,
} from "../../services/squadProtocol";

const MISSION: MissionMessage = {
  type: "mission",
  missionType: "MT_SURVIVAL",
  fighting: true,
  pace: { kills: 412, recentKpm: 240.5, averageKpm: null },
  arbitration: {
    elapsedSec: 610.2,
    drones: 14,
    totalEnemies: 412,
    expectedVitusMean: 6.1,
    expectedVitusStd: 1.2,
    avgDroneIntervalSec: 41.5,
    saturationPct: 63,
  },
};
const RESULT: ResultMessage = {
  type: "result",
  missionType: "MT_DEFENSE",
  endedAgoSec: 4.2,
  stats: {
    durationSec: 92.4,
    kills: 115,
    curve: { fromSec: 0, toSec: 92, bucketSec: 10, kills: [10, 12, 9] },
    waves: [{ index: 1, startSec: 0, durationSec: 20.5, kills: 37 }],
    steps: [{ key: "hive", atSec: 40, index: 1 }],
    objectives: [{ key: "waves", count: 3 }],
    relics: [],
    pauses: [{ fromSec: 30.5, toSec: 61 }],
  },
};
const HIT = {
  base: 8.6e9,
  damageType: "DT_EXPLOSION",
  sourceType: "TazronWeapon",
  target: "InfestedRunner1999Avatar211",
};
const read = (value: unknown) => decodeMessage(Buffer.from(JSON.stringify(value)));

describe("squad protocol", () => {
  it("reads back what it writes", () => {
    for (const message of [
      { type: "hello", version: 1 } as const,
      MISSION,
      { ...MISSION, arbitration: null },
      { type: "mission-over" } as const,
      RESULT,
      {
        type: "hits" as const,
        hits: [HIT, { base: null, damageType: null, sourceType: null, target: null }],
      },
      { type: "squad-hits" as const, player: "bossip", hits: [HIT] },
    ]) {
      expect(decodeMessage(encodeMessage(message))).toEqual(message);
    }
  });

  it("takes a relic plan, or the end of one, and nothing but game items in it", () => {
    const item = "/Lotus/Types/Recipes/Weapons/WeaponParts/CedoPrimeBarrel";
    const plan = { parts: [{ item, need: 2 }], relics: [{ relic: item, count: 4 }] };
    expect(read({ type: "relic-plan", plan: { ...plan, inventory: [1] } })).toEqual({
      type: "relic-plan",
      plan,
    });
    expect(read({ type: "relic-plan", plan: null })).toEqual({ type: "relic-plan", plan: null });
    for (const wrong of [
      undefined,
      { parts: [] },
      { ...plan, parts: [{ item: "C:/Lotus", need: 1 }] },
      { ...plan, parts: [{ item, need: 1.5 }] },
      { ...plan, relics: [{ relic: `${item}"><img`, count: 1 }] },
      { ...plan, relics: Array.from({ length: 101 }, () => ({ relic: item, count: 1 })) },
    ]) {
      expect(read({ type: "relic-plan", plan: wrong })).toBeNull();
    }
  });

  it("keeps only the fields it knows", () => {
    const pace = { ...MISSION.pace, note: "hi" };
    expect(read({ ...MISSION, pace, command: "rm" })).toEqual(MISSION);
    expect(read(JSON.parse('{"type":"mission-over","__proto__":{"admin":true}}'))).toEqual({
      type: "mission-over",
    });
  });

  it("takes a finished mission without the sender's relics or anyone else's name on it", () => {
    const relics = [{ item: "/Lotus/StoreItems/Types/Recipes/Forma", openedAfterSec: 30 }];
    const stats = { ...RESULT.stats, relics, sharedBy: "Someone" };
    expect(read({ ...RESULT, stats })).toEqual(RESULT);
  });

  it("takes hits from the versions that did not name the enemy yet", () => {
    const { target: _target, ...old } = HIT;
    expect(read({ type: "hits", hits: [old] })).toEqual({
      type: "hits",
      hits: [{ ...old, target: null }],
    });
  });

  it("skips a kind of message only a later version knows", () => {
    expect(read({ type: "loadout", frame: "Mesa" })).toEqual({ type: "unknown" });
  });

  it("refuses a message with anything out of place", () => {
    const pace = (change: object) => ({ ...MISSION, pace: { ...MISSION.pace, ...change } });
    const hits = (hit: object) => ({ type: "hits", hits: [{ ...HIT, ...hit }] });
    const stats = (change: object) => ({ ...RESULT, stats: { ...RESULT.stats, ...change } });
    for (const message of [
      null,
      [],
      "mission-over",
      {},
      { type: 7 },
      { ...RESULT, stats: null },
      { ...RESULT, endedAgoSec: 1e6 },
      stats({ kills: null }),
      stats({ kills: 1e9 }),
      stats({ durationSec: 1e12 }),
      stats({ curve: { ...RESULT.stats.curve, kills: [1e12] } }),
      stats({ waves: [{ index: 1, durationSec: 5, kills: 1e12 }] }),
      { type: "hello" },
      { ...MISSION, missionType: "<img src=x>" },
      { ...MISSION, fighting: "yes" },
      { ...MISSION, arbitration: undefined },
      pace({ kills: -1 }),
      pace({ kills: 1.5 }),
      pace({ kills: "412" }),
      pace({ kills: 1e9 }),
      pace({ recentKpm: 1e9 }),
      pace({ averageKpm: undefined }),
      hits({ base: 100 }),
      hits({ base: 1e300 }),
      hits({ damageType: "fire" }),
      hits({ sourceType: "Free platinum at evil.example" }),
      hits({ target: "<b>enemy</b>" }),
      { type: "squad-hits", hits: [HIT] },
      { type: "squad-hits", player: "a b", hits: [HIT] },
      { type: "hits", hits: [] },
      { type: "hits", hits: Array(MAX_HITS_PER_MESSAGE + 1).fill(HIT) },
    ]) {
      expect(read(message), JSON.stringify(message)).toBeNull();
    }
  });

  it("refuses what is no JSON or too long", () => {
    expect(decodeMessage(Buffer.from([0xff, 0x00, 0x7b]))).toBeNull();
    const padded = JSON.stringify({ type: "mission-over", pad: "x".repeat(MAX_MESSAGE_BYTES) });
    expect(decodeMessage(Buffer.from(padded))).toBeNull();
  });

  it("only sends hits the other side will take", () => {
    const odd = {
      base: DAMAGE_CAP - 127,
      damageType: "DT_1",
      sourceType: "/Lotus/A B",
      target: "Some one",
    };
    const sent = toSharedHit(odd);
    expect(sent).toEqual({ base: null, damageType: null, sourceType: null, target: null });
    expect(read({ type: "hits", hits: [sent, toSharedHit(HIT)] })).not.toBeNull();
  });
});
