import { describe, expect, it } from "vitest";

import {
  normalizeRelicPlanPush,
  pickedParts,
  planPartKey,
  planQueue,
  shortPrimeName,
  squadChance,
  wantedPartKeys,
  withoutOpened,
  type PlanCounts,
  type PlanRelicGroup,
  type RelicPlanOpening,
} from "../../config/shared/relicPlan";
import type { RelicQuality } from "../../config/shared/relicPlannerView";

const emptyPlanCounts = (): PlanCounts => ({ intact: 0, exceptional: 0, flawless: 0, radiant: 0 });

const CHASSIS = "/Lotus/Types/Recipes/WarframeRecipes/LavosPrimeChassisBlueprint";
const SYSTEMS = "/Lotus/Types/Recipes/WarframeRecipes/LavosPrimeSystemsBlueprint";
const BARREL = "/Lotus/Types/Recipes/Weapons/WeaponParts/CedoPrimeBarrel";
const LIMB = "/Lotus/Types/Recipes/Weapons/WeaponParts/PrimeDaikyuUpperLimb";

const CHANCES: Record<string, Record<RelicQuality, number>> = {
  common: { intact: 25.33, exceptional: 23.33, flawless: 20, radiant: 16.67 },
  uncommon: { intact: 11, exceptional: 13, flawless: 17, radiant: 20 },
  rare: { intact: 2, exceptional: 4, flawless: 6, radiant: 10 },
};

function relic(key: string, rewards: Array<[string, keyof typeof CHANCES]>): PlanRelicGroup {
  const qualities = Object.fromEntries(
    (["intact", "exceptional", "flawless", "radiant"] as const).map((quality) => [
      quality,
      {
        uniqueName: `/Lotus/Types/Game/Projections/${key}${quality}`,
        rewards: rewards.map(([uniqueName, rarity]) => ({
          uniqueName,
          chance: CHANCES[rarity][quality],
        })),
      },
    ]),
  );
  return { key, tier: key.split(" ")[0], qualities };
}

const counts = (change: Partial<PlanCounts>): PlanCounts => ({ ...emptyPlanCounts(), ...change });
const keys = (...names: string[]): Set<string> => new Set(names.map(planPartKey));

function opening(change: Partial<RelicPlanOpening>): RelicPlanOpening {
  return {
    id: 1,
    at: 0,
    relic: null,
    quality: null,
    options: [],
    picked: null,
    source: "screen",
    ...change,
  };
}

const GROUPS = [
  relic("Lith G14", [[CHASSIS, "common"]]),
  relic("Lith L8", [[SYSTEMS, "rare"]]),
  relic("Meso C11", [
    [CHASSIS, "common"],
    [LIMB, "uncommon"],
  ]),
  relic("Axi D6", [
    [CHASSIS, "common"],
    [BARREL, "uncommon"],
  ]),
  relic("Neo C7", [[LIMB, "uncommon"]]),
  relic("Requiem I", [[CHASSIS, "common"]]),
];

const OWNED = {
  "Lith G14": counts({ intact: 4 }),
  "Lith L8": counts({ intact: 3, radiant: 2 }),
  "Meso C11": counts({ intact: 4, exceptional: 1 }),
  "Axi D6": counts({ intact: 4 }),
  "Neo C7": counts({ intact: 2 }),
  "Requiem I": counts({ intact: 9 }),
};

const order = (input: Partial<Parameters<typeof planQueue>[0]>) =>
  planQueue({
    groups: GROUPS,
    owned: OWNED,
    wanted: keys(CHASSIS, SYSTEMS, BARREL),
    fissure: null,
    squadSize: 1,
    ...input,
  }).map((entry) => entry.group.key);

describe("planPartKey", () => {
  it("joins the set's and the relic's spelling of a part", () => {
    expect(planPartKey(CHASSIS)).toBe(planPartKey(CHASSIS.replace("Blueprint", "Component")));
    expect(planPartKey(CHASSIS)).not.toBe(planPartKey(SYSTEMS));
  });
});

describe("planQueue", () => {
  it("puts the best chance first and never offers a Requiem relic", () => {
    expect(order({})).toEqual(["Axi D6", "Lith G14", "Meso C11", "Lith L8"]);
  });

  it("keeps to the era of the fissure, and Omnia takes the four of them", () => {
    expect(order({ fissure: "Lith" })).toEqual(["Lith G14", "Lith L8"]);
    expect(order({ fissure: "Omnia" })).toEqual(order({}));
  });

  it("names the refinement with the best chance", () => {
    const [, rare] = planQueue({
      groups: GROUPS,
      owned: OWNED,
      wanted: keys(CHASSIS, SYSTEMS),
      fissure: "Lith",
      squadSize: 1,
    });
    expect(rare.group.key).toBe("Lith L8");
    expect(rare.quality).toBe("radiant");
    expect(rare.left).toBe(5);
    expect(rare.chance).toBeCloseTo(0.1);
  });

  it("weighs a friend's part, but leaves relics that only help them for the end", () => {
    const withFriend = { friendsWant: keys(LIMB) };
    expect(order(withFriend)).toEqual(["Axi D6", "Meso C11", "Lith G14", "Lith L8", "Neo C7"]);
  });

  it("follows the player's own order and leaves kept relics out", () => {
    expect(order({ order: ["Lith L8", "Axi D6"] })).toEqual([
      "Lith L8",
      "Axi D6",
      "Lith G14",
      "Meso C11",
    ]);
    expect(order({ excluded: new Set(["Axi D6"]) })).not.toContain("Axi D6");
  });

  it("raises the chance with the squad, never past certainty", () => {
    expect(squadChance(0.25, 1)).toBeCloseTo(0.25);
    expect(squadChance(0.25, 4)).toBeCloseTo(1 - 0.75 ** 4);
    expect(squadChance(1.2, 2)).toBe(1);
  });
});

describe("openings", () => {
  it("stays on a relic that gave nothing, one copy down", () => {
    const openings = [opening({ relic: "Axi D6", quality: "intact" })];
    const left = withoutOpened(OWNED, openings);
    expect(left["Axi D6"]).toEqual(counts({ intact: 3 }));
    expect(OWNED["Axi D6"]).toEqual(counts({ intact: 4 }));
    expect(order({ owned: left })[0]).toBe("Axi D6");
  });

  it("drops a part once enough copies were taken", () => {
    const parts = [
      { uniqueName: CHASSIS, need: 2 },
      { uniqueName: SYSTEMS, need: 1 },
    ];
    const once = [opening({ picked: CHASSIS.replace("Blueprint", "Component") })];
    expect(wantedPartKeys(parts, once)).toEqual(keys(CHASSIS, SYSTEMS));
    expect(wantedPartKeys(parts, [...once, ...once])).toEqual(keys(SYSTEMS));
    expect(pickedParts([...once, opening({})]).get(planPartKey(CHASSIS))).toBe(1);
  });

  it("takes nothing off for a relic the plan did not name", () => {
    expect(withoutOpened(OWNED, [opening({ quality: "intact" })])).toEqual(OWNED);
    const gone = [opening({ relic: "Neo C7", quality: "radiant" })];
    expect(withoutOpened(OWNED, gone)).toEqual(OWNED);
  });
});

describe("normalizeRelicPlanPush", () => {
  it("keeps what is well formed and refuses the rest", () => {
    const plan = normalizeRelicPlanPush({
      showInGame: true,
      share: 1,
      squadSize: 9,
      parts: [
        { uniqueName: CHASSIS, need: 1 },
        { uniqueName: CHASSIS, need: 0 },
        { uniqueName: "C:/else", need: 1 },
        null,
      ],
      excluded: ["Axi D6", "Axi D6", 4],
      order: "none",
    });
    expect(plan).toEqual({
      showInGame: true,
      share: false,
      countFriends: false,
      squadSize: 1,
      parts: [{ uniqueName: CHASSIS, need: 1 }],
      excluded: ["Axi D6"],
      order: null,
    });
    expect(normalizeRelicPlanPush(null)).toBeNull();
    expect(normalizeRelicPlanPush({ parts: "all" })).toBeNull();
  });
});

describe("shortPrimeName", () => {
  it("drops what every chip would repeat", () => {
    expect(shortPrimeName("Lavos Prime Chassis Blueprint")).toBe("Lavos Chassis");
    expect(shortPrimeName("Cedo Prime Blueprint")).toBe("Cedo Blueprint");
    expect(shortPrimeName("Orthos Prime - Manche")).toBe("Orthos - Manche");
    expect(shortPrimeName("Lavos Prime - Systèmes (Schéma)")).toBe("Lavos - Systèmes");
    expect(shortPrimeName("Lavos Prime (Schéma)")).toBe("Lavos (Schéma)");
  });
});
