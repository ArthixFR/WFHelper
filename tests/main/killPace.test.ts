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

  it("stands still while the squad picks its relics", () => {
    const before = steady(240, 120);
    const pause = { fromSec: 120, toSec: Infinity };
    const paused = { kills: 480, recentKpm: 240, averageKpm: 240 };
    expect(killPaceAt(before, 0, 200, [pause])).toEqual(paused);

    pause.toSec = 155;
    const after = steady(240, 30, 155).map(({ t, kills }) => ({ t, kills: kills + 480 }));
    expect(killPaceAt([...before, ...after], 0, 185, [pause])).toEqual({
      kills: 600,
      recentKpm: 240,
      averageKpm: 240,
    });
    // A minute of play after the last reading, and not of waiting.
    expect(killPaceAt(before, 0, 215, [pause])).toMatchObject({ recentKpm: 240 });
    expect(killPaceAt(before, 0, 216, [pause])).toMatchObject({ recentKpm: null });
  });

  it("looks back past several pauses for its minute", () => {
    const samples = [
      { t: 0, kills: 0 },
      { t: 100, kills: 100 },
      { t: 130, kills: 100 },
      { t: 150, kills: 140 },
      { t: 180, kills: 140 },
      { t: 200, kills: 180 },
    ];
    const pauses = [
      { fromSec: 100, toSec: 130 },
      { fromSec: 150, toSec: 180 },
    ];
    expect(killPaceAt(samples, 0, 200, pauses)).toMatchObject({ recentKpm: 100 });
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
