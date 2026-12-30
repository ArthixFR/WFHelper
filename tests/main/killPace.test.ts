import { describe, expect, it } from "vitest";

import { isFighting, killPaceAt, type KillSample } from "../../services/killPace";

/** One reading every 5 s at a steady pace. */
function steady(kpm: number, seconds: number, from = 0): KillSample[] {
  return Array.from({ length: seconds / 5 + 1 }, (_, i) => ({
    t: from + i * 5,
    kills: (i * 5 * kpm) / 60,
  }));
}

describe("live kill pace", () => {
  it("has nothing for a client, whose log has no spawns", () => {
    expect(killPaceAt([], 0, 300)).toBeNull();
  });

  it("waits for a stretch long enough to be a pace", () => {
    expect(killPaceAt([{ t: 100, kills: 0 }], 100, 104)).toEqual({
      kills: 0,
      recentKpm: null,
      averageKpm: null,
    });
    expect(killPaceAt(steady(120, 5), 0, 5)).toMatchObject({ recentKpm: null });
    expect(killPaceAt(steady(120, 10), 0, 10)).toMatchObject({ recentKpm: 120, averageKpm: 120 });
  });

  it("counts the last minute apart from the mission's average", () => {
    const slow = steady(60, 120);
    const fast = steady(300, 60, 120).map(({ t, kills }) => ({ t, kills: kills + 120 }));
    expect(killPaceAt([...slow, ...fast.slice(1)], 0, 180)).toEqual({
      kills: 420,
      recentKpm: 300,
      averageKpm: 140,
    });
  });

  it("holds the last pace through a lull, then drops it once it is a minute old", () => {
    const samples = steady(240, 60);
    expect(killPaceAt(samples, 0, 90)).toMatchObject({ recentKpm: 240, averageKpm: 160 });
    expect(killPaceAt(samples, 0, 120)).toMatchObject({ recentKpm: 240 });
    expect(killPaceAt(samples, 0, 121)).toMatchObject({ recentKpm: null, kills: 240 });
  });

  it("shows where killing is the point, and in a Netracell only while its cell charges", () => {
    for (const type of ["MT_SURVIVAL", "MT_DEFENSE", "MT_ENDLESS_EXTERMINATION", "MT_RACKET"]) {
      expect(isFighting(type, false), type).toBe(true);
    }
    for (const type of ["MT_INTEL", "MT_ASSASSINATION", "MT_CAPTURE", "MT_RAILJACK", "MT_HIVE"]) {
      expect(isFighting(type, false), type).toBe(false);
    }
    expect(isFighting("MT_VAULTS", false)).toBe(false);
    expect(isFighting("MT_VAULTS", true)).toBe(true);
  });
});
