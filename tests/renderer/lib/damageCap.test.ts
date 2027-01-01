import { describe, expect, it } from "vitest";

import {
  capMultiple,
  damageTypeLabel,
  formatHitDamage,
  groupDamageCapWeapons,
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

describe("grouping capped hits by weapon", () => {
  const CAP = 2147483647;
  const hit = (sourceLabel: string, base: number | null, player?: string) => ({
    at: 1,
    base: base ?? CAP,
    exact: base !== null,
    damageType: null,
    sourceLabel,
    sourceType: null,
    player: player ?? "Me",
    mine: !player,
  });

  it("has one entry per weapon and teammate, the most hits first, with all of its hits", () => {
    const weapons = groupDamageCapWeapons([
      { hit: hit("Tazicor", 9e9), mission: "Mot" },
      { hit: { ...hit("Torid", null, "bossip"), times: 64, sharedBy: "bossip" }, mission: "Mot" },
      { hit: hit("Torid", 5e10, "bossip"), mission: "Mot" },
      { hit: { ...hit("Tazicor", null), times: 196 }, mission: "Mot" },
      { hit: hit("Tazicor", 3e12), mission: "Hydron" },
      { hit: hit("Tazicor", null), mission: "Hydron" },
      { hit: hit("Torid", 4e9), mission: "Hydron" },
    ]);
    expect(weapons.map((w) => [w.sourceLabel, w.player, w.sharedBy, w.count, w.best.base])).toEqual(
      [
        ["Tazicor", null, null, 199, 3e12],
        ["Torid", "bossip", "bossip", 65, 5e10],
        ["Torid", null, null, 1, 4e9],
      ],
    );
    expect(weapons[0]?.exact.map((row) => [row.hit.base, row.mission])).toEqual([
      [3e12, "Hydron"],
      [9e9, "Mot"],
    ]);
    expect(weapons[0]?.past).toMatchObject({ count: 197, missions: ["Mot", "Hydron"] });
    expect(weapons[2]?.past).toBeNull();
  });

  it("puts the strongest first between weapons with as many hits", () => {
    const weapons = groupDamageCapWeapons([
      { hit: hit("Felarx", null) },
      { hit: hit("Laetum", 4e9) },
    ]);
    expect(weapons.map((w) => w.sourceLabel)).toEqual(["Laetum", "Felarx"]);
  });
});
