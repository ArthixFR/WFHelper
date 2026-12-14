import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DropRow } from "../../config/shared/dropTypes";
import { flattenForTest, missionDropTable, setRowsForTest } from "../../services/dropData";
import type { EndlessRotationEvent, MissionReadyEvent } from "../../services/endlessRotationParser";
import {
  buildLootRotationPayload,
  buildMissionStartPayload,
  payloadRewards,
  stripMissionNameDecorations,
  tableCandidates,
  type LootRotationPayload,
} from "../../services/lootRotation";

vi.mock("electron", () => ({
  app: { getPath: () => "unused" },
}));

const row = (item: string, place: string, chance: number, rarity = "Common"): DropRow => ({
  item,
  place,
  rarity,
  chance,
  kind: "mission",
});

function event(overrides: Partial<EndlessRotationEvent> = {}): EndlessRotationEvent {
  return {
    type: "rotation-complete",
    kind: "survival",
    missionTypeRaw: "MT_SURVIVAL",
    nodeId: "SolNode409",
    missionName: "Mot (Void)",
    arbitration: false,
    completed: 2,
    finished: "A",
    next: "B",
    nextMilestone: { unit: "minute", value: 15 },
    conduits: null,
    nextByConduits: null,
    trigger: "survival-tier",
    ...overrides,
  };
}

function ready(overrides: Partial<MissionReadyEvent> = {}): MissionReadyEvent {
  return {
    type: "mission-ready",
    kind: "survival",
    missionTypeRaw: "MT_SURVIVAL",
    nodeId: "SolNode409",
    missionName: null,
    arbitration: false,
    ...overrides,
  };
}

const REGIONS: Record<string, string> = {
  SolNode409: "Mot (Void)",
  SolNode18: "Rhea (Saturn)",
  SolNode25: "Apollo (Lua)",
  SolNode64: "Umbriel (Uranus)",
  ClanNode16: "Ur (Uranus)",
};
const deps = {
  regionLabel: (id: string) => REGIONS[id] ?? null,
  tradableSlug: (name: string) => (name.endsWith("Relic") ? name : null),
};

const items = (payload: LootRotationPayload | null) =>
  payload?.sections.map((s) => [s.rotation, s.rewards.map((r) => r.item)]);

describe("node -> WFCD mission table", () => {
  beforeEach(() => {
    setRowsForTest([
      row("Axi V8 Relic", "Mot (Void), Rotation B", 10, "Uncommon"),
      row("Axi A2 Relic", "Mot (Void), Rotation B", 25),
      row("Endo", "Mot (Void), Rotation A", 50),
      row("Vitus Essence", "Arbitrations, Rotation B", 30, "Rare"),
      row("Kavat Genetic Code", "Apollo (Lua)", 40),
      row("Lith G1 Relic", "Apollo (Lua)", 60),
      row("Data Mass", "Umbriel (Uranus), Rotation A", 50),
      row("Neo N9 Relic", "Umbriel (Uranus), Rotation C", 20),
      row("Credits", "Ur (Uranus), Rotation A", 70),
      row("Orokin Cell", "Ur (Uranus), Rotation B", 30),
      row("Ash Prime", "Ur (Uranus), Rotation C", 1),
      { ...row("Not a mission", "Mot (Void), Rotation B", 99), kind: "relic" },
    ]);
  });

  it("lists the next rotation from the English region label, best chance first", () => {
    const payload = buildLootRotationPayload(event(), deps);
    expect(payload).toMatchObject({ phase: "rotation", place: "Mot (Void)", node: "Mot (Void)" });
    expect(items(payload)).toEqual([["B", ["Axi A2 Relic", "Axi V8 Relic"]]]);
    expect(payloadRewards(payload)[0]).toMatchObject({ slug: "axi_a2_relic", price: null });
  });

  it("carries the game-language name next to the English one", () => {
    const french: Record<string, string> = { "Axi A2 Relic": "Relique Axi A2" };
    const payload = buildLootRotationPayload(event(), {
      ...deps,
      localizedItem: (name) => french[name] ?? null,
    });
    const [localized, english] = payloadRewards(payload);
    expect(localized).toMatchObject({ item: "Axi A2 Relic", itemDisplay: "Relique Axi A2" });
    expect(localized.slug).toBe("axi_a2_relic");
    expect(english.item).toBe("Axi V8 Relic");
    expect(english).not.toHaveProperty("itemDisplay");
  });

  it("uses the shared arbitration table on an arbitration", () => {
    const payload = buildLootRotationPayload(
      event({ arbitration: true, missionName: "Mot (Void) - Arbitration" }),
      deps,
    );
    expect(payload.place).toBe("Arbitrations");
    expect(payload.node).toBe("Mot (Void)");
    expect(items(payload)).toEqual([["B", ["Vitus Essence"]]]);
  });

  it("falls back to the logged mission name when the node id is unknown", () => {
    const payload = buildLootRotationPayload(
      event({ nodeId: "SolNode999", missionName: "Mot (Void) - Steel Path" }),
      deps,
    );
    expect(payload.place).toBe("Mot (Void)");
  });

  it("reports no table rather than guessing", () => {
    const none = buildLootRotationPayload(event({ nodeId: "SolNode18", missionName: null }), deps);
    expect(none.node).toBe("Rhea (Saturn)");
    expect(none.place).toBeNull();
    expect(none.sections).toEqual([]);
  });

  it("shows the rotations the next disruption round can pay", () => {
    const payload = buildLootRotationPayload(
      event({
        kind: "disruption",
        nodeId: "ClanNode16",
        completed: 2,
        finished: "A",
        next: "C",
        conduits: 2,
        nextByConduits: ["A", "B", "B", "C"],
      }),
      deps,
    );
    expect(items(payload)).toEqual([
      ["A", ["Credits"]],
      ["B", ["Orokin Cell"]],
      ["C", ["Ash Prime"]],
    ]);
    expect(payload.conduits).toBe(2);
  });
});

describe("mission start card", () => {
  beforeEach(() => {
    setRowsForTest([
      row("Endo", "Mot (Void), Rotation A", 50),
      row("Axi A2 Relic", "Mot (Void), Rotation B", 25),
      row("Kavat Genetic Code", "Apollo (Lua)", 40),
      row("Lith G1 Relic", "Apollo (Lua)", 60),
      row("Data Mass", "Umbriel (Uranus), Rotation A", 50),
      row("Neo N9 Relic", "Umbriel (Uranus), Rotation C", 20),
      row("Credits", "Ur (Uranus), Rotation A", 70),
      row("Orokin Cell", "Ur (Uranus), Rotation B", 30),
    ]);
  });

  it("shows the first rotation of a tracked endless mode", () => {
    const payload = buildMissionStartPayload(ready(), deps);
    expect(payload).toMatchObject({ phase: "start", next: "A", finished: null, kind: "survival" });
    expect(items(payload)).toEqual([["A", ["Endo"]]]);
  });

  it("shows the single table of a mission that pays once", () => {
    const payload = buildMissionStartPayload(
      ready({ kind: "other", missionTypeRaw: "MT_CAPTURE", nodeId: "SolNode25" }),
      deps,
    );
    expect(payload).toMatchObject({ modeLabel: "Capture", next: null });
    expect(items(payload)).toEqual([[null, ["Lith G1 Relic", "Kavat Genetic Code"]]]);
  });

  it("shows every rotation of a mode whose payouts are not tracked", () => {
    const payload = buildMissionStartPayload(
      ready({ kind: "other", missionTypeRaw: "MT_INTEL", nodeId: "SolNode64" }),
      deps,
    );
    expect(payload).toMatchObject({ modeLabel: "Spy", next: null });
    expect(items(payload)).toEqual([
      ["A", ["Data Mass"]],
      ["C", ["Neo N9 Relic"]],
    ]);
  });

  it("shows what the first disruption round pays for its conduits", () => {
    const payload = buildMissionStartPayload(
      ready({ kind: "disruption", missionTypeRaw: "MT_ARTIFACT", nodeId: "ClanNode16" }),
      deps,
    );
    expect(payload?.nextByConduits).toEqual(["A", "A", "A", "B"]);
    expect(items(payload)).toEqual([
      ["A", ["Credits"]],
      ["B", ["Orokin Cell"]],
    ]);
  });

  it("shows nothing for a node without a table (hubs, free roam)", () => {
    expect(buildMissionStartPayload(ready({ nodeId: "SolNode228" }), deps)).toBeNull();
  });

  it("finds a node missing from the region table by its logged name put back in English", () => {
    setRowsForTest([row("Tauforged Amber Archon Shard", "Assassination (Fornax)", 4)]);
    const event = ready({
      kind: "other",
      missionTypeRaw: "MT_ASSASSINATION",
      nodeId: "TauNode103",
      missionName: "ASSASSINAT (FORNAX)",
    });
    expect(buildMissionStartPayload(event, deps)).toBeNull();
    setRowsForTest([row("Tauforged Amber Archon Shard", "ASSASSINAT (FORNAX)", 4)]);
    expect(buildMissionStartPayload(event, deps)?.node).toBe("Assassinat (Fornax)");
    setRowsForTest([row("Tauforged Amber Archon Shard", "Assassination (Fornax)", 4)]);
    const payload = buildMissionStartPayload(event, {
      ...deps,
      englishMissionName: (name: string) =>
        name === "ASSASSINAT (FORNAX)" ? "ASSASSINATION (FORNAX)" : null,
    });
    expect(payload).toMatchObject({ place: "ASSASSINATION (FORNAX)" });
    expect(items(payload)).toEqual([[null, ["Tauforged Amber Archon Shard"]]]);
  });
});

describe("mission table index", () => {
  it("indexes the rows the WFCD flatten produces, rotations and single tables alike", () => {
    const flattened = flattenForTest({
      missionRewards: {
        Sedna: {
          Hydron: {
            gameMode: "Defense",
            rewards: {
              A: [{ itemName: "Lith S3 Relic", rarity: "Uncommon", chance: 12.5 }],
              B: [{ itemName: "Meso N5 Relic", rarity: "Uncommon", chance: 14 }],
              C: [{ itemName: "Neo V5 Relic", rarity: "Rare", chance: 6 }],
            },
          },
          Yam: {
            gameMode: "Capture",
            rewards: [{ itemName: "Endo", rarity: "Common", chance: 40 }],
          },
        },
      },
      transientRewards: [
        {
          objectiveName: "Arbitrations",
          rewards: [{ itemName: "Endo", rotation: "C", chance: 9, rarity: "Uncommon" }],
        },
      ],
    });
    setRowsForTest(flattened);
    expect(missionDropTable(["Hydron (Sedna)"])?.table.rotations?.C.map((r) => r.item)).toEqual([
      "Neo V5 Relic",
    ]);
    expect(missionDropTable(["yam (sedna)"])?.table).toMatchObject({
      rotations: null,
      single: [expect.objectContaining({ item: "Endo" })],
    });
    expect(missionDropTable(["Arbitrations"])?.table.rotations?.C.map((r) => r.item)).toEqual([
      "Endo",
    ]);
    expect(missionDropTable(["Nowhere (Void)", null, undefined])).toBeNull();
  });
});

describe("table candidates", () => {
  it("strips arbitration and other suffixes from the logged name", () => {
    expect(stripMissionNameDecorations("Oestrus (Eris) - Arbitration")).toBe("Oestrus (Eris)");
    expect(stripMissionNameDecorations("Arbitration: Casta (Ceres)")).toBe("Casta (Ceres)");
    expect(stripMissionNameDecorations("Hydron (Sedna)")).toBe("Hydron (Sedna)");
    expect(stripMissionNameDecorations(null)).toBeNull();
  });

  it("puts the arbitration table first, then the region label, then the name", () => {
    expect(
      tableCandidates({ arbitration: true, missionName: "Mot (Void) - Arbitration" }, "Mot (Void)"),
    ).toEqual(["Arbitrations", "Mot (Void)"]);
    // Railjack: DE says "Venus Proxima", WFCD files the node under Venus; not the Veil.
    expect(
      tableCandidates({ arbitration: false, missionName: null }, "Bifrost Echo (Venus Proxima)"),
    ).toEqual(["Bifrost Echo (Venus Proxima)", "Bifrost Echo (Venus)"]);
    expect(
      tableCandidates({ arbitration: false, missionName: null }, "Flexa (Veil Proxima)"),
    ).toEqual(["Flexa (Veil Proxima)"]);
    expect(tableCandidates({ arbitration: false, missionName: "Hydron" }, null)).toEqual([
      "Hydron",
    ]);
  });

  it("adds the logged name put back in English after the name itself", () => {
    const english = (name: string) => (name === "SURVIE (FORNAX)" ? "SURVIVAL (FORNAX)" : null);
    expect(
      tableCandidates({ arbitration: false, missionName: "SURVIE (FORNAX)" }, null, english),
    ).toEqual(["SURVIE (FORNAX)", "SURVIVAL (FORNAX)"]);
    expect(
      tableCandidates({ arbitration: false, missionName: "Olivine (Perita)" }, null, english),
    ).toEqual(["Olivine (Perita)"]);
  });
});
