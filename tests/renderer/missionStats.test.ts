import { describe, expect, it } from "vitest";

import type { MissionRunStats } from "../../config/shared/missionStatsTypes.js";
import {
  averageWaveSec,
  killsPerMinute,
  missionPhases,
  missionRatePoints,
  missionZones,
  playedSec,
  slowestWave,
  waveKills,
  waveTimeLabel,
} from "../../src/lib/missionStats.js";

function stats(curve: MissionRunStats["curve"]): MissionRunStats {
  return {
    durationSec: 100,
    kills: 10,
    curve,
    waves: [],
    steps: [],
    objectives: [],
    relics: [],
  };
}

describe("mission stats for display", () => {
  it("has no rate without kills or time", () => {
    expect(killsPerMinute(null, 60)).toBeNull();
    expect(killsPerMinute(5, 0)).toBeNull();
    expect(killsPerMinute(50, 30)).toBe(100);
  });

  it("rates a shorter last bucket by its own length", () => {
    const bars = missionRatePoints(
      stats({ fromSec: 10, toSec: 27, bucketSec: 10, kills: [10, 7] }),
    );
    expect(bars.map((bar) => bar.perMinute)).toEqual([60, 60]);
    expect(bars[1]).toMatchObject({ fromSec: 20, toSec: 27 });
  });

  it("folds a sliver of a last bucket into the one before it", () => {
    const bars = missionRatePoints(
      stats({ fromSec: 0, toSec: 21, bucketSec: 10, kills: [10, 10, 1] }),
    );
    expect(bars).toHaveLength(2);
    expect(bars[1]).toMatchObject({ fromSec: 10, toSec: 21, kills: 11, perMinute: 60 });
  });

  it("rates a mission and its buckets without the pauses", () => {
    const run = {
      ...stats({ fromSec: 0, toSec: 50, bucketSec: 10, kills: [10, 5, 0, 1, 10] }),
      pauses: [{ fromSec: 15, toSec: 38 }],
    };
    expect(playedSec(run, 0, run.durationSec)).toBe(77);
    expect(playedSec(stats(null), 0, 100)).toBe(100);
    expect(missionRatePoints(run)).toEqual([
      { fromSec: 0, toSec: 10, kills: 10, perMinute: 60 },
      { fromSec: 10, toSec: 40, kills: 6, perMinute: (6 * 60) / 7 },
      { fromSec: 40, toSec: 50, kills: 10, perMinute: 60 },
    ]);
  });

  it("cuts the mission at its steps and ends on the extraction", () => {
    const run = { ...stats(null), durationSec: 74.5 };
    expect(missionPhases(run)).toEqual([]);
    expect(
      missionPhases({
        ...run,
        steps: [
          { key: "target-found", atSec: 14.4 },
          { key: "target-captured", atSec: 24.7 },
        ],
      }),
    ).toEqual([
      { key: "target-found", fromSec: 0, toSec: 14.4 },
      { key: "target-captured", fromSec: 14.4, toSec: 24.7 },
      { key: "extraction", fromSec: 24.7, toSec: 74.5 },
    ]);
  });

  it("keeps the number of the vaults and terminals", () => {
    const phases = missionPhases({
      ...stats(null),
      steps: [{ key: "vault-alarm", atSec: 60, index: 3 }],
    });
    expect(phases[0]).toEqual({ key: "vault-alarm", index: 3, fromSec: 0, toSec: 60 });
    expect(phases[1]).not.toHaveProperty("index");
  });

  it("ends on the extermination a spy mission turned into", () => {
    const run: MissionRunStats = {
      ...stats(null),
      durationSec: 163.9,
      steps: [
        { key: "vault-alarm", atSec: 116.3, index: 1 },
        { key: "exterminate-started", atSec: 116.3 },
      ],
    };
    expect(missionPhases(run).map((phase) => [phase.key, phase.fromSec, phase.toSec])).toEqual([
      ["vault-alarm", 0, 116.3],
      ["exterminated", 116.3, 163.9],
    ]);
    run.steps.push({ key: "exterminated", atSec: 150 });
    expect(missionPhases(run).map((phase) => phase.key)).toEqual([
      "vault-alarm",
      "exterminated",
      "extraction",
    ]);
  });

  it("averages the waves and names the slowest", () => {
    const waves = [23.2, 19.9, 16.7].map((durationSec, i) => ({
      index: i + 1,
      durationSec,
      kills: null,
    }));
    expect(averageWaveSec(waves)).toBeCloseTo(19.93);
    expect(slowestWave(waves)?.index).toBe(1);
    expect(averageWaveSec([])).toBeNull();
    expect(slowestWave([])).toBeNull();
  });

  it("compares zones by their kills, only when each has a count", () => {
    const zones = [500, 380, 620].map((kills, i) => ({ index: i + 1, durationSec: 151.7, kills }));
    expect(waveKills(zones)).toEqual({ average: 500, fewest: { index: 2, kills: 380 } });
    expect(waveKills([...zones, { index: 4, durationSec: 151.7, kills: null }])).toBeNull();
    expect(waveKills([])).toBeNull();
  });

  it("places the zones on the kill curve and rates each by its own time", () => {
    const run: MissionRunStats = {
      ...stats({ fromSec: 0, toSec: 310, bucketSec: 155, kills: [150, 300] }),
      objectives: [{ key: "zones", count: 2 }],
      waves: [
        { index: 1, startSec: 2, durationSec: 150, kills: 150 },
        { index: 2, startSec: 165, durationSec: 150, kills: 300 },
      ],
    };
    // The curve stops at the last spawn, a little before the end of the last zone.
    expect(missionZones(run)).toMatchObject([
      { index: 1, fromSec: 2, toSec: 152, perMinute: 60, share: 0.5 },
      { index: 2, fromSec: 165, toSec: 310, perMinute: 120, share: 1 },
    ]);
    const [first, second] = run.waves;
    const unplaced = { index: 2, durationSec: 150, kills: 300 };
    expect(missionZones({ ...run, waves: [first, unplaced] })).toHaveLength(1);
    expect(missionZones({ ...run, waves: [first, { ...second, kills: null }] })).toHaveLength(1);
    expect(missionZones({ ...run, curve: null })).toEqual([]);
    expect(missionZones({ ...run, objectives: [{ key: "rounds", count: 2 }] })).toEqual([]);
  });

  it("shows tenths under a minute only", () => {
    expect(waveTimeLabel(16.7, "en")).toBe("16.7 s");
    expect(waveTimeLabel(75.4, "en")).toBe("1:15");
  });
});
