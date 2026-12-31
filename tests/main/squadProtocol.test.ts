import { describe, expect, it } from "vitest";

import { DAMAGE_CAP } from "../../config/shared/damageCapTypes";
import {
  decodeMessage,
  encodeMessage,
  MAX_HITS_PER_MESSAGE,
  MAX_MESSAGE_BYTES,
  toSharedHit,
  type MissionMessage,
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
const HIT = { base: 8.6e9, damageType: "DT_EXPLOSION", sourceType: "TazronWeapon" };
const read = (value: unknown) => decodeMessage(Buffer.from(JSON.stringify(value)));

describe("squad protocol", () => {
  it("reads back what it writes", () => {
    for (const message of [
      { type: "hello", version: 1 } as const,
      MISSION,
      { ...MISSION, arbitration: null },
      { type: "mission-over" } as const,
      { type: "hits" as const, hits: [HIT, { base: null, damageType: null, sourceType: null }] },
    ]) {
      expect(decodeMessage(encodeMessage(message))).toEqual(message);
    }
  });

  it("keeps only the fields it knows", () => {
    const pace = { ...MISSION.pace, note: "hi" };
    expect(read({ ...MISSION, pace, command: "rm" })).toEqual(MISSION);
    expect(read(JSON.parse('{"type":"mission-over","__proto__":{"admin":true}}'))).toEqual({
      type: "mission-over",
    });
  });

  it("refuses a message with anything out of place", () => {
    const pace = (change: object) => ({ ...MISSION, pace: { ...MISSION.pace, ...change } });
    const hits = (hit: object) => ({ type: "hits", hits: [{ ...HIT, ...hit }] });
    for (const message of [
      null,
      [],
      "mission-over",
      {},
      { type: "run", command: "calc" },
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
    const odd = { base: DAMAGE_CAP - 127, damageType: "DT_1", sourceType: "/Lotus/A B" };
    const sent = toSharedHit(odd);
    expect(sent).toEqual({ base: null, damageType: null, sourceType: null });
    expect(read({ type: "hits", hits: [sent, toSharedHit(HIT)] })).not.toBeNull();
  });
});
