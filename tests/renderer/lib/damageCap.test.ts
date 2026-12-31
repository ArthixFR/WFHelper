import { describe, expect, it } from "vitest";

import {
  capMultiple,
  damageTypeLabel,
  formatHitDamage,
  groupDamageCapRows,
  matchDamageCapMissions,
} from "../../../src/lib/damageCap.js";
import type { DamageCapMission, MissionRewardSummaryView } from "../../../src/types/ipc.js";

function summary(id: string, endedAt: number): MissionRewardSummaryView {
  return { id, endedAt, readAt: endedAt, missionCount: 1, items: [], credits: 0, endo: 0 };
}

function capMission(id: string, endedAt: number | null): DamageCapMission {
  return {
    id,
    startedAt: 0,
    endedAt,
    node: null,
    nodeLabel: null,
    missionName: null,
    count: 1,
    maxBase: 3e9,
    hits: [],
  };
}

describe("damage cap missions in the Missions tab", () => {
  it("pairs each mission with the recorded mission that ended closest", () => {
    const summaries = [summary("a", 1_000_000), summary("b", 1_600_000)];
    const matched = matchDamageCapMissions(summaries, [
      capMission("x", 1_003_000),
      capMission("y", 1_598_000),
    ]);
    expect(matched.get("a")?.map((m) => m.id)).toEqual(["x"]);
    expect(matched.get("b")?.map((m) => m.id)).toEqual(["y"]);
  });

  it("leaves out running missions and ends too far from any record", () => {
    const matched = matchDamageCapMissions(
      [summary("a", 1_000_000)],
      [capMission("running", null), capMission("far", 1_000_000 + 5 * 60_000)],
    );
    expect(matched.size).toBe(0);
  });

  it("formats the cap multiple and the damage types", () => {
    expect(capMultiple(344_416_000_000, "en")).toBe("×160");
    expect(capMultiple(3e9, "en")).toBe("×1.4");
    expect(capMultiple(2e9, "en")).toBe("");
    expect(formatHitDamage(2147483647, false, "en")).toBe("≥ 2.1B");
    expect(formatHitDamage(3.44e11, true, "en")).toBe("344B");
    const t = (key: string) => `<${key}>`;
    expect(damageTypeLabel("explosion", t)).toBe("<pt.element.blast>");
    expect(damageTypeLabel("radiant", t)).toBe("Radiant");
    expect(damageTypeLabel(null, t)).toBe("");
  });
});

describe("grouping hits without a real amount", () => {
  const hit = (sourceLabel: string, base: number, exact: boolean, player?: string) => ({
    at: base,
    base,
    exact,
    damageType: null,
    sourceLabel,
    sourceType: null,
    player: player ?? null,
    mine: player ? false : true,
  });

  it("folds ≥ hits per source and teammate, after the exact hits", () => {
    const rows = groupDamageCapRows([
      { hit: hit("Nokko", 2147483647, false), mission: "Mot" },
      { hit: hit("Tazron", 9e9, true), mission: "Mot" },
      { hit: hit("Nokko", 2147483647, false), mission: "Hydron" },
      { hit: hit("Nokko", 2147483647, false), mission: "Mot" },
      { hit: hit("Nokko", 2147483647, false, "Oxysifyy"), mission: "Mot" },
      { hit: hit("Nautilus", 5e10, true), mission: "Hydron" },
    ]);
    expect(
      rows.map((r) => [r.hit.sourceLabel, r.hit.player, r.count, r.mission, r.missions]),
    ).toEqual([
      ["Nautilus", null, 1, "Hydron", 1],
      ["Tazron", null, 1, "Mot", 1],
      ["Nokko", null, 3, null, 2],
      ["Nokko", "Oxysifyy", 1, "Mot", 1],
    ]);
  });

  it("counts what a folded hit stands for", () => {
    const folded = { ...hit("Nokko", 2147483647, false), times: 12 };
    expect(groupDamageCapRows([{ hit: folded }])[0]?.count).toBe(12);
    const both = [{ hit: folded }, { hit: hit("Nokko", 2147483647, false) }];
    expect(groupDamageCapRows(both)[0]?.count).toBe(13);
  });
});
