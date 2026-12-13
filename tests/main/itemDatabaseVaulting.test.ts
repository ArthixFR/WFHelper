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
const REDEEMER_PRIME = "/Lotus/Weapons/Tenno/Melee/Gunblade/RedeemerPrime/RedeemerPrimeWep";
const REDEEMER_PRIME_BLADE = "/Lotus/Types/Recipes/Weapons/WeaponParts/RedeemerPrimeBlade";

describe("itemDatabase shared components and obtainable relic rewards", () => {
  afterEach(() => {
    itemDb.setObtainableRelicRewards(new Set());
    itemDb.buildDatabase();
  });

  it("a resource used by a vaulted prime keeps its own status", () => {
    itemDb.buildDatabase();
    expect(itemDb.lookupItem(REDEEMER_PRIME)?.vaulted).toBe(true);
    expect(itemDb.lookupItem(OROKIN_CELL)?.vaulted).toBe(false);
  });

  it("a part a relic still drops unvaults the part and the item it builds", () => {
    itemDb.setObtainableRelicRewards(new Set(["Redeemer Prime Blade"]));
    itemDb.buildDatabase();
    expect(itemDb.lookupItem(REDEEMER_PRIME_BLADE)?.vaulted).toBe(false);
    expect(itemDb.lookupItem(REDEEMER_PRIME)?.vaulted).toBe(false);
  });
});
