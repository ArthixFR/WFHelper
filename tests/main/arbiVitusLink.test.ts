import { describe, expect, it } from "vitest";

import type { ArbiRunRecord } from "../../config/shared/arbiTypes";
import type { MissionRewardSummary } from "../../config/shared/missionRewardsTypes";
import {
  VITUS_UNIQUE_NAME,
  findRunForSummary,
  vitusFromSummary,
} from "../../services/arbiVitusLink";

const ENDED_AT = Date.parse("2026-11-20T21:30:00Z");

function run(overrides: Partial<ArbiRunRecord> = {}): ArbiRunRecord {
  return {
    id: "2026-11-20_21-00-00",
    startedAt: ENDED_AT - 1_800_000,
    endedAt: ENDED_AT,
    missionName: "Arbitration: Casta Defense (Ceres)",
    node: "Casta Defense (Ceres)",
    missionType: "defense",
    missionTypeRaw: "MT_DEFENSE",
    solNode: "SolNode131",
    durationSec: 1_800,
    rotations: 10,
    drones: 120,
    totalEnemies: 2_400,
    vitusActual: null,
    logFile: null,
    logSizeBytes: 0,
    endReason: "mission-end",
    source: "live",
    stats: null,
    ...overrides,
  };
}

function summary(overrides: Partial<MissionRewardSummary> = {}): MissionRewardSummary {
  return {
    id: `${ENDED_AT}-1`,
    endedAt: ENDED_AT + 4_000,
    readAt: ENDED_AT + 7_000,
    missionCount: 1,
    missionType: "MT_DEFENSE",
    node: "SolNode131_EliteAlert",
    items: [
      { uniqueName: VITUS_UNIQUE_NAME, count: 37 },
      { uniqueName: "/Lotus/Types/Items/MiscItems/Plastids", count: 120 },
    ],
    credits: 50_000,
    endo: 400,
    ...overrides,
  };
}

describe("vitusFromSummary", () => {
  it("counts the Vitus Essence a single mission brought", () => {
    expect(vitusFromSummary(summary())).toBe(37);
  });

  it("gives nothing for a read that carries several missions", () => {
    expect(vitusFromSummary(summary({ missionCount: 2 }))).toBeNull();
  });

  it("gives nothing when the rewards hold no Vitus at all", () => {
    expect(vitusFromSummary(summary({ items: [] }))).toBeNull();
  });
});

describe("findRunForSummary", () => {
  it("matches the live run on the same arbitration node that ended with it", () => {
    const target = run();
    const other = run({ id: "other", solNode: "SolNode25" });
    expect(findRunForSummary([other, target], summary())).toBe(target);
  });

  it("picks the run whose end is closest", () => {
    const near = run({ id: "near", endedAt: ENDED_AT + 2_000 });
    const far = run({ id: "far", endedAt: ENDED_AT - 60_000 });
    expect(findRunForSummary([far, near], summary())).toBe(near);
  });

  it("rejects a run that ended more than two minutes away", () => {
    expect(findRunForSummary([run({ endedAt: ENDED_AT - 180_000 })], summary())).toBeNull();
  });

  it("rejects the same star chart node outside an arbitration", () => {
    expect(findRunForSummary([run()], summary({ node: "SolNode131" }))).toBeNull();
  });

  it("rejects a different engine mission type", () => {
    expect(findRunForSummary([run()], summary({ missionType: "MT_SURVIVAL" }))).toBeNull();
  });

  it("leaves imported runs and runs without a node alone", () => {
    expect(findRunForSummary([run({ source: "imported" })], summary())).toBeNull();
    expect(findRunForSummary([run({ solNode: null })], summary())).toBeNull();
  });
});
