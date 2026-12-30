import { describe, expect, it } from "vitest";

import type { AdversaryOffer } from "../../../config/shared/adversaryVendors.js";
import {
  buildAdversaryWeapons,
  filterAdversary,
  sortAdversary,
  summarizeAdversary,
  type AdversaryFilters,
  type AdversaryWeapon,
} from "../../../src/lib/adversary.js";
import type { ItemDbEntry, RawInventoryData } from "../../../src/types/inventory.js";

const NUKOR = "/Lotus/Weapons/Grineer/KuvaLich/Secondaries/Nukor/KuvaNukor";
const AYANGA = "/Lotus/Weapons/Grineer/HeavyWeapons/GrnHeavyGrenadeLauncher";
const LIVIA = "/Lotus/Weapons/Corpus/Melee/CrpBriefcase2HKatana/CrpBriefcase2HKatana";
const EXEC = "/Lotus/Weapons/Tenno/Melee/Swords/CrpBigSlash/CrpBigSlash";
const TORXICA = "/Lotus/Weapons/Infested/InfestedLich/Pistols/1999InfSporePistol/Weapon";
const HEMA = "/Lotus/Weapons/Infested/InfestedLich/LongGuns/CodaHema";

const DB: Record<string, ItemDbEntry> = {
  [NUKOR]: { name: "Kuva Nukor", displayName: "Nukor Kuva", productCategory: "Pistols" },
  [AYANGA]: { name: "Kuva Ayanga", productCategory: "SpaceGuns" },
  [LIVIA]: { name: "Tenet Livia", productCategory: "Melee" },
  [EXEC]: { name: "Tenet Exec", productCategory: "Melee" },
  [TORXICA]: { name: "Dual Coda Torxica", productCategory: "Pistols" },
  [HEMA]: { name: "Coda Hema", productCategory: "LongGuns" },
  "/Lotus/Recipes/KuvaNukorBlueprint": {
    name: "Kuva Nukor Blueprint",
    productCategory: "Pistols",
    isBuildComponent: true,
  },
  "/Lotus/Resource/Kuva": { name: "Kuva", category: "Resource" },
  "/Lotus/Skins/KuvaCloak": { name: "Kuva Cloak", category: "Skin" },
  "/Lotus/Weapons/Tenno/Nukor": { name: "Nukor", productCategory: "Pistols" },
};

function fingerprint(tag: string, value: number): string {
  return JSON.stringify({ compat: "x", buffs: [{ Tag: tag, Value: value }] });
}

const INVENTORY: RawInventoryData = {
  Pistols: [
    { ItemType: NUKOR, Polarized: 2, UpgradeFingerprint: fingerprint("InnateRadDamage", 0) },
    {
      ItemType: NUKOR,
      Polarized: 5,
      UpgradeFingerprint: fingerprint("InnateMagDamage", 652783104),
    },
    { ItemType: "/Lotus/Weapons/Tenno/Nukor" },
  ],
  Melee: [
    { ItemType: LIVIA, UpgradeFingerprint: "not json" },
    { ItemType: EXEC, UpgradeFingerprint: fingerprint("InnateElectricityDamage", 1073741760) },
  ],
};

const MASTERY = [
  { uniqueName: NUKOR, rank: 40, status: "mastered" as const },
  { uniqueName: EXEC, rank: 12, status: "progress" as const },
  { uniqueName: HEMA, rank: 40, status: "mastered" as const },
];

const OFFERS: AdversaryOffer[] = [
  { vendor: "tenet", name: "Tenet Livia", element: "Heat", bonus: 42.1 },
  { vendor: "tenet", name: "Tenet Exec", element: "Impact", bonus: 30.1 },
  { vendor: "coda", name: "Coda Hema", element: "Radiation", bonus: 42.2 },
];

const weapons = buildAdversaryWeapons(DB, INVENTORY, MASTERY, OFFERS);

function byName(name: string): AdversaryWeapon {
  const weapon = weapons.find((entry) => entry.name === name);
  if (!weapon) throw new Error(`missing ${name}`);
  return weapon;
}

const names = (list: AdversaryWeapon[]): string[] => list.map((weapon) => weapon.name);
const ALL: AdversaryFilters = {
  faction: "all",
  slot: "all",
  element: "all",
  state: "all",
  search: "",
};

describe("buildAdversaryWeapons", () => {
  it("lists the weapons of the three families and nothing else named after them", () => {
    expect(names(weapons).sort()).toEqual([
      "Coda Hema",
      "Dual Coda Torxica",
      "Kuva Ayanga",
      "Kuva Nukor",
      "Tenet Exec",
      "Tenet Livia",
    ]);
    expect(byName("Dual Coda Torxica")).toMatchObject({ faction: "coda", slot: "secondary" });
    expect(byName("Kuva Ayanga").slot).toBe("archgun");
  });

  it("shows the best copy and keeps the others as fusion fodder", () => {
    expect(byName("Kuva Nukor")).toMatchObject({
      copies: 2,
      valence: { element: "Magnetic", bonus: 46.3 },
      spareValences: [{ element: "Radiation", bonus: 25 }],
      fusionsLeft: 3,
      rank: 40,
      forma: 5,
      mastered: true,
    });
  });

  it("keeps a weapon whose bonus cannot be read, without judging the offer on it", () => {
    const livia = byName("Tenet Livia");
    expect(livia.copies).toBe(1);
    expect(livia.valence).toBeUndefined();
    expect(livia.offer?.bonus).toBe(42.1);
    expect(livia.offerUse).toBeUndefined();
  });

  it("judges an offer against what is owned", () => {
    expect(byName("Tenet Exec").offerUse).toBeUndefined();
    expect(byName("Coda Hema").offerUse).toBe("unowned");
  });
});

describe("filterAdversary", () => {
  it("combines family, type, element, status and search", () => {
    expect(names(filterAdversary(weapons, { ...ALL, faction: "kuva" })).sort()).toEqual([
      "Kuva Ayanga",
      "Kuva Nukor",
    ]);
    expect(names(filterAdversary(weapons, { ...ALL, faction: "kuva", slot: "archgun" }))).toEqual([
      "Kuva Ayanga",
    ]);
    expect(names(filterAdversary(weapons, { ...ALL, element: "Magnetic" }))).toEqual([
      "Kuva Nukor",
    ]);
    expect(names(filterAdversary(weapons, { ...ALL, state: "improvable" }))).toEqual([
      "Kuva Nukor",
    ]);
    expect(names(filterAdversary(weapons, { ...ALL, state: "offered" }))).toEqual(["Coda Hema"]);
    expect(filterAdversary(weapons, { ...ALL, state: "missing" })).toHaveLength(3);
    // The localized label and the English name both match.
    expect(names(filterAdversary(weapons, { ...ALL, search: "nukor kuva" }))).toEqual([
      "Kuva Nukor",
    ]);
    expect(names(filterAdversary(weapons, { ...ALL, search: "kuva nukor" }))).toEqual([
      "Kuva Nukor",
    ]);
  });
});

describe("sortAdversary", () => {
  it("puts the highest bonus first and weapons that are not owned last", () => {
    expect(names(sortAdversary(weapons, "valence", "desc"))).toEqual([
      "Tenet Exec",
      "Kuva Nukor",
      "Tenet Livia",
      "Coda Hema",
      "Dual Coda Torxica",
      "Kuva Ayanga",
    ]);
  });

  it("keeps a sold weapon's old rank below the owned ones", () => {
    expect(names(sortAdversary(weapons, "rank", "desc")).slice(0, 4)).toEqual([
      "Kuva Nukor",
      "Tenet Exec",
      "Tenet Livia",
      "Coda Hema",
    ]);
  });

  it("sorts by the label on screen", () => {
    expect(names(sortAdversary(weapons, "name", "desc"))[2]).toBe("Kuva Nukor");
  });
});

describe("summarizeAdversary", () => {
  it("counts the owned weapons and those at the cap", () => {
    expect(summarizeAdversary(weapons)).toEqual({ total: 6, owned: 3, maxed: 1 });
  });
});
