import { afterEach, beforeAll, describe, expect, it } from "vitest";

import * as itemDb from "../../services/itemDatabase";

const KHORA_PRIME = "/Lotus/Powersuits/Khora/KhoraPrime";
const VENARI_PRIME = "/Lotus/Powersuits/Khora/Kavat/KhoraPrimeKavatPowerSuit";
const VENARI = "/Lotus/Powersuits/Khora/Kavat/KhoraKavatPowerSuit";

describe("itemDatabase companion vaulting", () => {
  beforeAll(() => {
    itemDb.buildDatabase();
  });

  it("Venari Prime follows Khora Prime's vaulted status (issue #49)", () => {
    const khoraPrime = itemDb.lookupItem(KHORA_PRIME);
    const venariPrime = itemDb.lookupItem(VENARI_PRIME);
    expect(khoraPrime).not.toBeNull();
    expect(venariPrime).not.toBeNull();
    // the inheritance is only observable while the parent frame is vaulted
    expect(khoraPrime?.vaulted).toBe(true);
    expect(venariPrime?.vaulted).toBe(true);
  });

  it("the regular Venari stays unvaulted like Khora", () => {
    expect(itemDb.lookupItem(VENARI)?.vaulted).toBe(false);
  });
});

const OROKIN_CELL = "/Lotus/Types/Items/MiscItems/OrokinCell";
const ATLAS_PRIME = "/Lotus/Powersuits/Brawler/AtlasPrime";
const ATLAS_PRIME_CHASSIS_BP = "/Lotus/Types/Recipes/WarframeRecipes/AtlasPrimeChassisBlueprint";

describe("itemDatabase shared components and obtainable relic rewards", () => {
  afterEach(() => {
    itemDb.setObtainableRelicRewards(new Set());
    itemDb.buildDatabase();
  });

  it("a resource used by a vaulted prime keeps its own status", () => {
    itemDb.buildDatabase();
    expect(itemDb.lookupItem(ATLAS_PRIME)?.vaulted).toBe(true);
    expect(itemDb.lookupItem(OROKIN_CELL)?.vaulted).toBe(false);
  });

  it("a relic @wfcd/items calls vaulted while listing its mission drops is not vaulted", () => {
    itemDb.buildDatabase();
    const mesoS16 = "/Lotus/Types/Game/Projections/T2VoidProjectionKullervoPrimeBBronze";
    expect(itemDb.lookupItem(mesoS16)?.vaulted).toBe(false);
  });

  it("such a relic unvaults the warframe part blueprint it drops, not only the part", () => {
    // Axi A27 is listed vaulted with mission drops; Mag Prime Chassis Blueprint is
    // also the name of the crafted chassis, the entry a lookup by name finds.
    itemDb.buildDatabase();
    const blueprint = "/Lotus/Types/Recipes/WarframeRecipes/MagPrimeChassisBlueprint";
    expect(itemDb.lookupItem(blueprint)?.vaulted).toBe(false);
    expect(itemDb.lookupItem("/Lotus/Powersuits/Mag/MagPrime")?.vaulted).toBe(false);
  });

  it("a part the drop tables still drop unvaults its blueprint and the item it builds", () => {
    itemDb.setObtainableRelicRewards(new Set(["Atlas Prime Chassis Blueprint"]));
    itemDb.buildDatabase();
    expect(itemDb.lookupItem(ATLAS_PRIME_CHASSIS_BP)?.vaulted).toBe(false);
    expect(itemDb.lookupItem(ATLAS_PRIME)?.vaulted).toBe(false);
  });
});
