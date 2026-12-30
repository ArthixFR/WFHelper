import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { setGameLocale } from "../../services/gameLocale";
import * as itemDb from "../../services/itemDatabase";
import { getRelicDatabase } from "../../services/relicService";

const SERRATION = "/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod";
const VITALITY = "/Lotus/Upgrades/Mods/Warframe/AvatarHealthMaxMod";

beforeAll(() => {
  itemDb.buildDatabase();
});

afterAll(() => {
  setGameLocale("en");
});

describe("item database game language", () => {
  it("ships no displayName at all while the game language is English", () => {
    setGameLocale("en");
    const lookup = itemDb.getRendererLookup();

    expect(lookup[SERRATION].name).toBe("Serration");
    expect(lookup[SERRATION].displayName).toBeUndefined();
    expect(Object.values(lookup).some((entry) => entry.displayName)).toBe(false);
  });

  it("adds displayName without ever moving the English join key", () => {
    setGameLocale("de");
    const lookup = itemDb.getRendererLookup();

    expect(lookup[SERRATION].name).toBe("Serration");
    expect(lookup[SERRATION].displayName).toBe("Einkerbung");
    expect(lookup[VITALITY].name).toBe("Vitality");
    expect(lookup[VITALITY].displayName).toBe("Vitalität");
  });

  // Frames and weapons are proper nouns DE leaves alone: dict.de.json really does
  // say "Excalibur Prime". Mods and arcanes are the categories German rewrites.
  it("translates the categories the German client actually translates", () => {
    setGameLocale("de");
    const entries = Object.values(itemDb.getRendererLookup());
    const share = (category: string) => {
      const of = entries.filter((entry) => entry.category === category);
      return of.filter((entry) => entry.displayName).length / of.length;
    };

    expect(share("Mod")).toBeGreaterThan(0.9);
    expect(share("Arcane")).toBeGreaterThan(0.9);
    expect(share("Resource")).toBeGreaterThan(0.85);
  });

  it("switches back cleanly, so a language change cannot leave stale names", () => {
    setGameLocale("zh");
    expect(itemDb.getRendererLookup()[SERRATION].displayName).toBe("膛线");

    setGameLocale("en");
    expect(itemDb.getRendererLookup()[SERRATION].displayName).toBeUndefined();
  });

  // DE gives recipes no name at all, so ours is composed. The pattern it ships
  // moves the word: Korean appends it, Spanish and Russian lead with it.
  it("localizes blueprint names through the pattern DE composes them with", () => {
    const blueprint = "/Lotus/Types/Recipes/Weapons/WeaponParts/DuviriRifleBarrelBlueprint";

    setGameLocale("en");
    expect(itemDb.getRendererLookup()[blueprint].name).toBe("Aeolak Barrel Blueprint");

    setGameLocale("ko");
    expect(itemDb.getRendererLookup()[blueprint].displayName).toBe("아이올락 배럴 설계도");

    setGameLocale("es");
    expect(itemDb.getRendererLookup()[blueprint].displayName).toBe("Plano de Cañón de Aeolak");
  });

  it("keeps the English name as the join key for a localized blueprint", () => {
    setGameLocale("ko");
    const blueprint =
      itemDb.getRendererLookup()[
        "/Lotus/Types/Recipes/Weapons/WeaponParts/DuviriRifleBarrelBlueprint"
      ];

    expect(blueprint.name).toBe("Aeolak Barrel Blueprint");
  });

  // Relics carry no name either, only an era and a code DE's pattern puts in place.
  it.each([
    ["fr", "Relique Lith A1"],
    ["de", "Lith-Relikt: A1"],
    ["zh", "古纪 A1 遗物"],
  ])("localizes relic names through DE's own pattern (%s)", (locale, expected) => {
    setGameLocale(locale);
    const relic = Object.values(itemDb.getRendererLookup()).find(
      (entry) => entry.name === "Lith A1 Relic",
    );

    expect(relic?.displayName).toBe(expected);
  });

  it("localizes the era where the client does", () => {
    setGameLocale("fr");
    expect(itemDb.localizedRelicName("Vanguard C1 Relic")).toBe("Relique Avant-Garde C1");
    expect(itemDb.localizedRelicName("Requiem Eterna Relic")).toBe("Relique Requiem Eterna");
  });

  it("knows a relic @wfcd names by its refinement, and nothing that is no relic", () => {
    setGameLocale("fr");
    expect(itemDb.localizedRelicName("Lith V12 Intact")).toBe("Relique Lith V12");
    expect(itemDb.localizedRelicName("Lith V12 Radiant")).toBe("Relique Lith V12");
    expect(itemDb.localizedRelicName("Void Relic")).toBeNull();
    expect(itemDb.localizedRelicName("Axi Relic")).toBeNull();
  });

  // Main reads the relic database before the renderer has sent the game language.
  it("renames relics and their rewards when the language arrives after the first read", () => {
    setGameLocale("en");
    const english = getRelicDatabase().groups["Lith A1"];
    expect(english.displayName).toBeUndefined();
    const reward = english.qualities.intact.rewards.find((r) => r.name.endsWith(" Blueprint"));
    expect(reward?.displayName).toBeUndefined();

    setGameLocale("fr");
    const french = getRelicDatabase().groups["Lith A1"];
    expect(french).toMatchObject({ name: "Lith A1", displayName: "Relique Lith A1" });
    const localized = french.qualities.intact.rewards.find((r) => r.name === reward?.name);
    expect(localized?.displayName).toMatch(/\(Schéma\)$/);

    setGameLocale("en");
    expect(getRelicDatabase().groups["Lith A1"].displayName).toBeUndefined();
  });
});
