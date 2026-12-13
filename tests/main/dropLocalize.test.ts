import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { DropRow } from "../../config/shared/dropTypes";
import * as dropData from "../../services/dropData";
import {
  localizeDropItem,
  localizeDropPlace,
  withLocalizedNames,
} from "../../services/dropLocalize";
import { setGameLocale } from "../../services/gameLocale";
import * as itemDb from "../../services/itemDatabase";

const row = (item: string, place: string, kind: DropRow["kind"]): DropRow => ({
  item,
  place,
  kind,
  rarity: "Common",
  chance: 10,
});

beforeAll(() => {
  itemDb.buildDatabase();
});

afterAll(() => {
  setGameLocale("en");
});

describe("drop row localization", () => {
  it("leaves every row alone while the game language is English", () => {
    setGameLocale("en");
    const source = row("Serration", "Apollodorus (Mercury), Rotation A", "mission");

    expect(withLocalizedNames(source)).toBe(source);
  });

  it("names items, counts and relics the way the French client does", () => {
    setGameLocale("fr");

    expect(localizeDropItem("Hildryn Prime Chassis Blueprint")).toBe("Hildryn Prime - Châssis");
    expect(localizeDropItem("Lith A1 Relic")).toBe("Relique Lith A1");
    expect(localizeDropItem("10X Corrupted Holokey")).toMatch(/^10X /);
    expect(localizeDropItem("10X Corrupted Holokey")).not.toBe("10X Corrupted Holokey");
  });

  it("translates node, planet, enemy and syndicate names but keeps rotation words", () => {
    setGameLocale("fr");

    expect(localizeDropPlace("Apollodorus (Mercury), Rotation A", "mission")).toBe(
      "Apollodorus (Mercure), Rotation A",
    );
    expect(localizeDropPlace("Steel Meridian, Brave", "syndicate")).toBe(
      "Le Méridien d'Acier, Brave",
    );
    expect(
      localizeDropPlace("Level 10 - 30 Orb Vallis Bounty, Rotation B (Final Stage)", "bounty"),
    ).toBe("Level 10 - 30 Vallée Orbis Bounty, Rotation B (Final Stage)");
  });

  it("brings a capitalised DE name back to sentence case", () => {
    setGameLocale("fr");
    const localized = localizeDropItem("2X Shelter Debt-Bond");

    expect(localized).toMatch(/^2X \p{Lu}/u);
    expect(localized?.slice(4)).toBe(localized?.slice(4).toLocaleLowerCase("fr"));
  });

  it("finds a row by its French name, with or without accents", () => {
    setGameLocale("fr");
    dropData.setRowsForTest([
      row("Lith A1 Relic", "Apollodorus (Mercury), Rotation A", "mission"),
      row("Steel Meridian Sigil", "Steel Meridian, Brave", "syndicate"),
    ]);

    const byItem = dropData.searchDrops("relique lith", "item");
    const byPlace = dropData.searchDrops("mercure", "place");

    expect(byItem.rows.map((r) => r.itemDisplay)).toEqual(["Relique Lith A1"]);
    expect(byPlace.rows.map((r) => r.placeDisplay)).toEqual(["Apollodorus (Mercure), Rotation A"]);
    expect(dropData.searchDrops("mercury", "place").total).toBe(1);
    expect(dropData.searchDrops("meridien d'acier", "place").total).toBe(1);
  });
});
