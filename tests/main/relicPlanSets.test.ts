import { beforeAll, describe, expect, it, vi } from "vitest";

import { planPartKey, type PlanCounts } from "../../config/shared/relicPlan.js";
import {
  buildPlanGoals,
  ownedRelicsHolding,
  partLabelInSet,
  partsToFarm,
  planNeeds,
  planSetOptions,
  sortPlanRelics,
  type PlanRelicRow,
} from "../../src/lib/relic/relicPlan.js";
import type { ItemDbEntry } from "../../src/types/inventory.js";
import type { RelicDatabase, RelicGroup } from "../../src/types/relics.js";

vi.mock("electron", () => ({
  app: { getPath: () => "", getAppPath: () => process.cwd(), isPackaged: false },
  net: {},
}));

const emptyPlanCounts = (): PlanCounts => ({ intact: 0, exceptional: 0, flawless: 0, radiant: 0 });

type ItemDb = Record<string, ItemDbEntry>;

// The real item and relic data: the spellings a set and a relic use live there.
let itemDb: ItemDb;
let relicDb: RelicDatabase;

beforeAll(async () => {
  const items = await import("../../services/itemDatabase.js");
  items.buildDatabase();
  itemDb = items.getRendererLookup() as unknown as ItemDb;
  const relics = await import("../../services/relicService.js");
  relicDb = relics.getRelicDatabase() as unknown as RelicDatabase;
});

const rootOf = (name: string): string => {
  const option = planSetOptions(itemDb, relicDb).find((set) => set.name === name);
  if (!option) throw new Error(`${name} is not a set`);
  return option.root;
};

function goals(
  names: Array<[string, number]>,
  change: Partial<Parameters<typeof buildPlanGoals>[0]> = {},
) {
  return buildPlanGoals({
    goals: names.map(([name, count]) => ({ root: rootOf(name), count })),
    itemDb,
    relicDb,
    ownership: new Map(),
    foundry: [],
    picked: new Map(),
    relics: {},
    excluded: new Set(),
    squadSize: 1,
    ...change,
  });
}

const partNames = (view: ReturnType<typeof goals>[number]) =>
  view.parts.map((part) => `${part.label} x${part.required}`);

describe("planSetOptions", () => {
  it("covers every Prime part a relic gives", () => {
    const options = planSetOptions(itemDb, relicDb);
    const all = goals(options.map((option) => [option.name, 1]));
    const inSets = new Set(all.flatMap((goal) => goal.parts.map((part) => part.key)));
    const left = Object.values(relicDb.groups)
      .flatMap((group) => group.qualities.intact?.rewards ?? [])
      .filter((reward) => /\bPrime\b/.test(reward.name))
      .filter((reward) => !inSets.has(planPartKey(reward.uniqueName ?? "")));
    expect(left.map((reward) => reward.name)).toEqual([]);
    expect(options.length).toBeGreaterThan(100);
  });

  it("asks for the two pistols inside a dual one", () => {
    const [akbronco] = goals([["Akbronco Prime", 1]]);
    expect(partNames(akbronco)).toEqual([
      "Blueprint x1",
      "Link x1",
      "Bronco Barrel x2",
      "Bronco Blueprint x2",
      "Bronco Receiver x2",
    ]);
    const bronco = Object.keys(itemDb).find((key) => itemDb[key].name === "Bronco Prime") ?? "";
    const [withOne] = goals([["Akbronco Prime", 1]], { ownership: new Map([[bronco, 1]]) });
    expect(partNames(withOne)).toContain("Bronco Barrel x1");
  });
});

describe("buildPlanGoals", () => {
  const spelled = (name: string, label: string, ending: string): string => {
    const part = goals([[name, 1]])[0].parts.find((row) => row.label === label);
    return (part?.uniqueName ?? "").replace(/(Blueprint|Component)$/, ending);
  };

  it("counts a held blueprint, a built part and one in the foundry", () => {
    const chassis = spelled("Voruna Prime", "Chassis", "Blueprint");
    const built = spelled("Voruna Prime", "Chassis", "Component");
    const systems = spelled("Voruna Prime", "Systems", "Component");
    const [voruna] = goals([["Voruna Prime", 2]], {
      ownership: new Map([
        [chassis, 1],
        [built, 1],
      ]),
      foundry: [systems],
    });
    const missing = Object.fromEntries(voruna.parts.map((part) => [part.label, part.missing]));
    expect(missing).toEqual({ Blueprint: 2, Chassis: 0, Neuroptics: 2, Systems: 1 });
  });

  it("gives one held copy to one set only", () => {
    const barrel = spelled("Bronco Prime", "Barrel", "Barrel").replace(/BarrelBarrel$/, "Barrel");
    const [bronco, akbronco] = goals(
      [
        ["Bronco Prime", 1],
        ["Akbronco Prime", 1],
      ],
      { ownership: new Map([[barrel, 1]]) },
    );
    expect(bronco.parts.find((part) => part.label === "Barrel")?.missing).toBe(0);
    expect(akbronco.parts.find((part) => part.label === "Bronco Barrel")?.missing).toBe(2);
    expect(planNeeds([bronco, akbronco]).get(planPartKey(barrel))?.missing).toBe(2);
  });

  it("tells a part without a relic from one still to open", () => {
    const axi = { ...emptyPlanCounts(), intact: 4 };
    const [cedo] = goals([["Cedo Prime", 1]], { relics: { "Axi D6": axi } });
    const states = Object.fromEntries(cedo.parts.map((part) => [part.label, part.state]));
    expect(states).toEqual({
      Barrel: "wanted",
      Blueprint: "none",
      Receiver: "none",
      Stock: "none",
    });
    expect(cedo.chance).toBeNull();
    const kept = goals([["Cedo Prime", 1]], {
      relics: { "Axi D6": axi },
      excluded: new Set(["Axi D6"]),
    });
    expect(kept[0].parts.every((part) => part.state === "none")).toBe(true);
    const farm = partsToFarm(planNeeds([cedo]), relicDb).map(({ part }) => part.label);
    expect(farm).toEqual(["Blueprint", "Receiver", "Stock"]);
  });

  it("works out the odds of the last part, alone and with a squad", () => {
    const parts = goals([["Cedo Prime", 1]])[0].parts;
    const picked = new Map(
      parts.filter((part) => part.label !== "Barrel").map((part) => [part.key, 1]),
    );
    const relics = { "Axi D6": { ...emptyPlanCounts(), intact: 3 } };
    const [solo] = goals([["Cedo Prime", 1]], { picked, relics });
    expect(solo.chance).toBeCloseTo(1 - 0.89 ** 3, 3);
    const [duo] = goals([["Cedo Prime", 1]], { picked, relics, squadSize: 2 });
    expect(duo.chance).toBeCloseTo(1 - 0.89 ** 6, 3);
    const all = new Map(parts.map((part) => [part.key, 1]));
    expect(goals([["Cedo Prime", 1]], { picked: all })[0].chance).toBe(1);
  });

  it("still answers fast when there are too many combinations to go through", () => {
    const relics = Object.fromEntries(
      Object.values(relicDb.groups).map((group) => [
        group.key,
        { intact: 60, exceptional: 0, flawless: 0, radiant: 60 },
      ]),
    );
    const started = performance.now();
    const [voruna] = goals([["Voruna Prime", 5]], { relics });
    expect(voruna.chance).toBeGreaterThan(0.5);
    expect(voruna.chance).toBeLessThanOrEqual(1);
    expect(performance.now() - started).toBeLessThan(1_500);
  });
});

describe("partLabelInSet", () => {
  it("leaves out the set a part repeats, whatever the language writes around it", () => {
    expect(partLabelInSet("Lavos Prime - Châssis", "Lavos Prime")).toBe("Châssis");
    expect(partLabelInSet("Lavos Prime (Schéma)", "Lavos Prime")).toBe("Schéma");
    expect(partLabelInSet("Chassis", "Lavos Prime")).toBe("Chassis");
    expect(partLabelInSet("Lavos Prime", "Lavos Prime")).toBe("Lavos Prime");
  });
});

describe("ownedRelicsHolding", () => {
  it("adds up every refinement and says nothing of a part no relic has", () => {
    const part = goals([["Cedo Prime", 1]])[0].parts.find((row) => row.label === "Barrel");
    const relics = {
      "Axi D6": { ...emptyPlanCounts(), intact: 4 },
      "Axi A21": { ...emptyPlanCounts(), intact: 3, radiant: 1 },
    };
    const held = ownedRelicsHolding(relicDb, relics, part?.uniqueName);
    expect(held?.copies).toBe(8);
    expect(held?.relics.map(({ group }) => group.key)).toEqual(["Axi A21", "Axi D6"]);
    expect(ownedRelicsHolding(relicDb, {}, part?.uniqueName)?.copies).toBe(0);
    expect(
      ownedRelicsHolding(relicDb, relics, "/Lotus/Types/Items/MiscItems/OrokinCell"),
    ).toBeNull();
  });
});

describe("sortPlanRelics", () => {
  const row = (key: string, chance: number, left: number, rarities: string[]): PlanRelicRow => ({
    group: { key, name: key, tier: "Lith", code: "", imageUrl: null, qualities: {} } as RelicGroup,
    counts: emptyPlanCounts(),
    left,
    quality: "intact",
    rewards: rarities.map((rarity, index) => ({
      name: `${key} ${index}`,
      uniqueName: `/Lotus/${key}${index}`,
      rarity,
      chance: 1,
      urlName: null,
      ducats: null,
    })),
    chance,
    excluded: false,
  });
  const rows = [
    row("Lith A1", 0.1, 9, ["Rare"]),
    row("Lith B1", 0.5, 2, ["Common"]),
    row("Lith C1", 0.3, 5, ["Common", "Uncommon"]),
  ];
  const sorted = (...args: [Parameters<typeof sortPlanRelics>[2], boolean, string[]?]) =>
    sortPlanRelics(rows, [], args[0], args[1], args[2] ?? []).map(({ group }) => group.key);

  it("follows each criterion both ways", () => {
    expect(sorted("chance", true)).toEqual(["Lith B1", "Lith C1", "Lith A1"]);
    expect(sorted("chance", false)).toEqual(["Lith A1", "Lith C1", "Lith B1"]);
    expect(sorted("parts", true)[0]).toBe("Lith C1");
    expect(sorted("stock", true)).toEqual(["Lith A1", "Lith C1", "Lith B1"]);
    expect(sorted("rare", true)).toEqual(["Lith A1", "Lith C1", "Lith B1"]);
  });

  it("keeps the player's order and puts new relics after it", () => {
    expect(sorted("manual", true, ["Lith C1", "Lith A1"])).toEqual([
      "Lith C1",
      "Lith A1",
      "Lith B1",
    ]);
  });
});
