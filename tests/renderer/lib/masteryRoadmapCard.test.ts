import { describe, expect, it } from "vitest";

import { en, type MessageKey } from "../../../src/i18n/en.js";
import type { MasteryRoadmapRecommendation } from "../../../src/lib/masteryRoadmap.js";
import {
  arrivesAsBlueprint,
  describeRoadmapCard,
  splitEmphasis,
  type RoadmapText,
} from "../../../src/lib/masteryRoadmapCard.js";
import type { ComponentInfo, ItemDbEntry } from "../../../src/types/inventory.js";

const NOW = Date.UTC(2026, 11, 31, 12);
const HOUR = 3_600_000;
const FRAME = "/Lotus/Types/Recipes/WarframeRecipes/MesaPrime";
const RIFLE = "/Lotus/Types/Recipes/Weapons/WeaponParts/SomaPrime";

const RECIPE = { buildPrice: 0, buildTime: 86_400, num: 1, ingredients: [] };
const itemDb: Record<string, ItemDbEntry> = {
  "/Item": { name: "Mesa Prime", recipe: RECIPE },
  [`${FRAME}Blueprint`]: { isBuildComponent: true, buildsProduct: "/Item" },
  [`${FRAME}ChassisComponent`]: { isBuildComponent: true, recipe: RECIPE },
  [`${FRAME}HelmetComponent`]: { isBuildComponent: true, recipe: RECIPE },
  [`${FRAME}SystemsComponent`]: { isBuildComponent: true, recipe: RECIPE },
  [`${RIFLE}Barrel`]: { isBuildComponent: true },
  [`${RIFLE}Stock`]: { isBuildComponent: true },
};

function part(name: string, uniqueName: string, over: Partial<ComponentInfo> = {}): ComponentInfo {
  return { name, uniqueName, itemCount: 1, ownedCount: 0, ...over };
}

const HELD = { ownedCount: 1, owned: true };
const main = (over = {}) => part("Blueprint", `${FRAME}Blueprint`, over);
const chassis = (over = {}) => part("Chassis", `${FRAME}ChassisComponent`, over);
const neuroptics = (over = {}) => part("Neuroptics", `${FRAME}HelmetComponent`, over);
const systems = (over = {}) => part("Systems", `${FRAME}SystemsComponent`, over);
const barrel = (over = {}) => part("Barrel", `${RIFLE}Barrel`, over);
const stock = (over = {}) => part("Stock", `${RIFLE}Stock`, over);

function item(over: Partial<MasteryRoadmapRecommendation>): MasteryRoadmapRecommendation {
  return {
    name: "Mesa Prime",
    internalName: "/Item",
    uniqueName: "/Item",
    imageUrl: null,
    category: "Warframes",
    categoryLabel: "Warframes",
    status: "missing",
    rank: 0,
    maxRank: 30,
    isPrime: true,
    masteryReq: 0,
    vaulted: false,
    tradable: true,
    description: "",
    masteryXp: 0,
    masteryXpRemaining: 3_000,
    platinum: null,
    estimatedCost: null,
    owned: false,
    foundryState: undefined,
    components: [],
    drops: [],
    wikiaUrl: null,
    access: "owned",
    xpPerPlatinum: null,
    relicProbability: null,
    relevantRelicCount: 0,
    ...over,
  };
}

function say({ key, params = {} }: RoadmapText): string {
  return en[key as MessageKey].replace(/\{(\w+)\}/g, (_match, name: string) =>
    String(params[name]),
  );
}

function read(over: Partial<MasteryRoadmapRecommendation>, currentRank: number | null = 30) {
  const card = describeRoadmapCard(item(over), { currentRank, itemDb, nowMs: NOW });
  return { ...card, todo: say(card.todo), notes: card.notes.map(say) };
}

describe("describeRoadmapCard for owned items", () => {
  it("says which ranks are left", () => {
    const card = read({ rank: 12, masteryXp: 1_200, masteryXpRemaining: 1_800 });

    expect(card.ownership).toBe("owned");
    expect(card.todo).toBe("*Level* from 12 to 30");
    expect(card.progress).toEqual({ kind: "level", rank: 12, maxRank: 30, bankedRank: 12 });
    expect(card.notes).toEqual([]);
  });

  it("shows the ranks already credited after a Forma reset, and the Formas left", () => {
    const card = read({
      rank: 8,
      maxRank: 40,
      rankCap: 34,
      masteryXp: 3_200,
      masteryXpRemaining: 800,
    });

    expect(card.todo).toBe("*Level* from 8 to 34");
    expect(card.progress).toMatchObject({ rank: 8, bankedRank: 32 });
    expect(card.notes).toEqual([
      "Ranks 1 to 32 already count toward your mastery",
      "3 Formas left to reach rank 40",
    ]);
  });

  it("asks for a Forma once the item sits at its cap", () => {
    const at = (rank: number) =>
      read({ rank, maxRank: 40, rankCap: 38, masteryXp: 3_800, masteryXpRemaining: 200 });

    expect(at(38).todo).toBe("*Polarize*, then level to 40");
    expect(at(38).notes).toEqual(["1 Forma left to reach rank 40"]);
    expect(at(37).todo).toBe("*Level* from 37 to 38");
  });

  it("gilds a modular build first and never reads it as not owned", () => {
    const card = read({ access: "gild", needsGilding: true });

    expect(card.ownership).toBe("owned");
    expect(card.todo).toBe("*Gild*, then level to 30");
    expect(card.notes).toEqual(["Earns no mastery until it is gilded"]);
  });

  it("does not lock an owned item behind its mastery rank", () => {
    expect(read({ rank: 3, masteryReq: 13 }, 12)).toMatchObject({ rankLocked: false, notes: [] });
  });
});

describe("describeRoadmapCard for items in the Foundry", () => {
  // The running build spent its parts, so every row reads as missing here.
  const components = [main(), chassis(), neuroptics(), systems()];

  it("tracks the build instead of the parts it already spent", () => {
    const card = read({
      access: "building",
      components,
      foundryEndDate: new Date(NOW + 6 * HOUR),
    });

    expect(card.ownership).toBe("foundry");
    expect(card.todo).toBe("*Wait* for the build to finish");
    expect(card.progress).toMatchObject({ kind: "build", share: 0.75, ready: false });
    expect(card.notes).toEqual([]);
  });

  it("switches to claiming when the timer runs out while the card is open", () => {
    const card = read({ access: "building", components, foundryEndDate: new Date(NOW - 1) });

    expect(card.todo).toBe("*Claim* it, then level to 30");
    expect(card.progress).toMatchObject({ share: 1, ready: true });
  });

  it("keeps the build bar out when the end time is unknown", () => {
    expect(read({ access: "building", components, foundryEndDate: null }).progress).toMatchObject({
      share: null,
      ready: false,
    });
  });
});

describe("describeRoadmapCard for items still to build", () => {
  it("starts a build whose parts are all there", () => {
    const card = read({
      access: "buildable",
      components: [main(HELD), chassis(HELD), neuroptics(HELD), systems(HELD)],
    });

    expect(card.ownership).toBe("missing");
    expect(card.todo).toBe("*Start* the build");
    expect(card.progress).toMatchObject({ kind: "parts", owned: 4, total: 4 });
  });

  it("tells parts to claim from parts still building", () => {
    const building = { building: true };
    const waiting = [main(HELD), chassis(HELD), neuroptics(building), systems(building)];
    const ready = [
      main(HELD),
      chassis(HELD),
      neuroptics({ ...building, buildReady: true }),
      systems(building),
    ];

    const card = read({ access: "foundryParts", components: waiting });
    expect(card.todo).toBe("*Wait* for 2 parts in the Foundry, then build");
    expect(card.notes).toEqual(["In the Foundry: Neuroptics, Systems"]);
    expect(read({ access: "foundryParts", components: ready }).todo).toBe(
      "*Claim* 1 part in the Foundry, then build",
    );
  });

  it("crafts parts held as blueprints before the build", () => {
    const blueprint = { ...HELD, blueprintHeld: true };
    const card = read({
      access: "craftParts",
      components: [main(HELD), chassis(blueprint), neuroptics(HELD), systems(blueprint)],
    });

    expect(card.todo).toBe("*Craft* 2 parts, then build");
    expect(card.progress).toMatchObject({ owned: 2, total: 4 });
    // Finished parts lead the track even though the set lists them in between.
    expect(card.progress?.kind === "parts" && card.progress.parts.map((p) => p.status)).toEqual([
      "owned",
      "owned",
      "blueprint",
      "blueprint",
    ]);
    expect(card.notes).toEqual(["To craft: Chassis, Systems"]);
  });

  it("puts a mastery rank the account lacks before the Market purchase", () => {
    const market = { access: "marketBlueprint" as const, masteryReq: 13, components: [main()] };

    expect(read(market, 13).todo).toBe("*Buy* the blueprint, then build");
    expect(read(market, 13).notes).toEqual([]);
    expect(read(market, 12)).toMatchObject({
      rankLocked: true,
      todo: "*Reach MR 13*, then buy the blueprint",
      notes: ["Needs MR 13, you are MR 12"],
    });
    expect(read(market, null).rankLocked).toBe(false);
  });
});

describe("describeRoadmapCard for items to acquire", () => {
  it("asks for blueprints when the missing parts drop as blueprints", () => {
    const card = read({
      access: "relics",
      components: [main(HELD), chassis({ ...HELD, blueprintHeld: true }), neuroptics(), systems()],
    });

    expect(card.todo).toBe("*Get* 2 blueprints from your relics, then craft them");
    expect(card.notes).toEqual(["Needed as blueprint: Neuroptics, Systems", "To craft: Chassis"]);
  });

  it("asks for parts when a weapon drops them ready to use", () => {
    const card = read({
      name: "Soma Prime",
      access: "platinum",
      estimatedCost: 45,
      platinum: 80,
      components: [main(HELD), barrel(), stock()],
    });

    expect(card.todo).toBe("*Buy* 2 parts from players");
    expect(card.notes).toEqual(["Needed: Barrel, Stock"]);
  });

  it("keeps both kinds apart when a weapon lacks its blueprint and a part", () => {
    const card = read({
      name: "Soma Prime",
      access: "relics",
      components: [main(), barrel(), stock(HELD)],
    });

    expect(card.todo).toBe("*Get* 2 parts from your relics");
    expect(card.notes).toEqual(["Needed: Barrel", "Needed as blueprint: Soma Prime"]);
  });

  it("counts the copies still missing of a part needed twice", () => {
    const card = read({
      access: "relics",
      components: [main(HELD), barrel({ itemCount: 2, ownedCount: 1 })],
    });

    expect(card.todo).toBe("*Get* 1 part from your relics");
    expect(card.notes).toEqual(["Needed: Barrel 1/2"]);
    expect(card.progress).toMatchObject({ parts: [{}, { status: "missing", heldShare: 0.5 }] });
  });

  it("drops the set name the game puts before a localized part", () => {
    const card = read({
      displayName: "Mesa Prime",
      access: "relics",
      components: [neuroptics({ displayName: "Mesa Prime - Neuroptiques" })],
    });

    expect(card.notes).toEqual(["Needed as blueprint: Neuroptiques"]);
  });

  it("recommends the full set when it is the cheaper purchase", () => {
    const card = read({
      access: "platinum",
      estimatedCost: 60,
      platinum: 60,
      components: [main(), chassis()],
    });

    expect(card.todo).toBe("*Buy* the full set from a player, then build");
    expect(card.notes).toEqual([]);
  });

  it("buys an item without parts as a whole", () => {
    const card = read({ access: "platinum", estimatedCost: 60, platinum: 60 });

    expect(card.todo).toBe("*Buy* the item from a player");
    expect(card.progress).toBeNull();
  });

  it("explains the smaller reward of an item levelled and then sold", () => {
    const card = read({
      access: "platinum",
      status: "progress",
      rank: 18,
      masteryXp: 3_600,
      masteryXpRemaining: 2_400,
      estimatedCost: 60,
      platinum: 60,
      components: [main()],
    });

    expect(card.ownership).toBe("missing");
    expect(card.notes).toEqual(["Ranks 1 to 18 already count toward your mastery"]);
  });
});

describe("describeRoadmapCard for Lich weapons to hunt", () => {
  const hunt = (name: string, category: string, nowMs = NOW) => {
    const card = describeRoadmapCard(
      item({ name, category, access: "hunt", maxRank: 40, components: [] }),
      { currentRank: 30, itemDb, nowMs },
    );
    return { ...card, todo: say(card.todo), notes: card.notes.map(say) };
  };

  it("names who has the weapon", () => {
    expect(hunt("Kuva Nukor", "Secondary").todo).toBe("*Defeat* a Kuva Lich, then level to 40");
    expect(hunt("Tenet Arca Plasmor", "Primary").todo).toBe(
      "*Defeat* a Sister of Parvos, then level to 40",
    );
    expect(hunt("Tenet Livia", "Melee")).toMatchObject({
      ownership: "missing",
      progress: null,
      todo: "*Buy* it from Ergo Glast, then level to 40",
      notes: ["On sale right now"],
    });
  });

  it("waits for the batch that has the Coda weapon", () => {
    const start = Date.UTC(2025, 2, 18);
    const now = start + HOUR;
    expect(hunt("Coda Hema", "Primary", now)).toMatchObject({
      todo: "*Buy* it from Eleanor, then level to 40",
      notes: ["On sale right now"],
    });
    expect(hunt("Coda Hirudo", "Melee", now)).toMatchObject({
      todo: "*Wait* until Eleanor sells it again",
      notes: ["Back on sale in 3d 23h"],
    });
    expect(hunt("Coda Hirudo", "Melee", start + 4 * 24 * HOUR).notes).toEqual([
      "On sale right now",
    ]);
  });

  it("does not rule out a Coda weapon neither batch lists yet", () => {
    expect(hunt("Coda Newcomer", "Melee").todo).toBe("*Buy* it from Eleanor, then level to 40");
  });
});

describe("arrivesAsBlueprint", () => {
  it("follows the recipe data, and the name only without any", () => {
    expect(arrivesAsBlueprint(systems(), itemDb)).toBe(true);
    expect(arrivesAsBlueprint(main(), itemDb)).toBe(true);
    expect(arrivesAsBlueprint(barrel(), itemDb)).toBe(false);
    expect(arrivesAsBlueprint({ name: "Blueprint" }, itemDb)).toBe(true);
    expect(arrivesAsBlueprint({ name: "Barrel" }, itemDb)).toBe(false);
  });

  it("does not take a Necramech pod for a blueprint", () => {
    const pod = "/Lotus/Types/Gameplay/InfestedMicroplanet/Resources/Mechs/NecromechPartWeaponPod";
    const db = { [pod]: { isBuildComponent: true, recipe: RECIPE } };

    expect(arrivesAsBlueprint({ name: "Voidrig Weapon Pod", uniqueName: pod }, db)).toBe(false);
  });
});

describe("splitEmphasis", () => {
  it("marks the words between asterisks wherever they fall", () => {
    expect(splitEmphasis("*Buy* it")).toEqual([
      { text: "Buy", strong: true },
      { text: " it", strong: false },
    ]);
    expect(splitEmphasis("Bau *starten*")).toEqual([
      { text: "Bau ", strong: false },
      { text: "starten", strong: true },
    ]);
  });
});
