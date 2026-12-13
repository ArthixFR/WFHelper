import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { setGameLocale } from "../../services/gameLocale";
import * as itemDb from "../../services/itemDatabase";
import * as relicService from "../../services/relicService";
import { localizedRewardSpellings, withLocalizedRewardNames } from "../../services/rewardOcrNames";
import {
  matchItemsDetailed,
  matchSingleRewardTextDetailed,
  type SortedItem,
} from "../../services/rewardScannerMatch";

let english: SortedItem[] = [];

function frenchPool(): SortedItem[] {
  setGameLocale("fr");
  const spelling = (item: SortedItem) => item.ocrName || item.name;
  return withLocalizedRewardNames(english).sort((a, b) => spelling(b).length - spelling(a).length);
}

beforeAll(() => {
  itemDb.buildDatabase();
  english = relicService.getRelicRewardItems();
});

afterAll(() => {
  setGameLocale("en");
});

describe("localized reward spellings", () => {
  it("adds nothing while the game language is English", () => {
    setGameLocale("en");
    expect(withLocalizedRewardNames(english)).toHaveLength(english.length);
  });

  it("spells a component reward with and without DE's blueprint word", () => {
    setGameLocale("fr");
    const rhino = english.find((item) => item.name === "Rhino Prime Chassis Blueprint");
    expect(rhino).toBeDefined();
    expect(localizedRewardSpellings(rhino!.name, (rhino!.uniqueName as string) ?? null)).toEqual([
      "Rhino Prime - Châssis",
      "Rhino Prime - Châssis (Schéma)",
    ]);
  });

  it("keeps the stack count DE leaves out of the name", () => {
    setGameLocale("fr");
    const forma = english.find((item) => item.name === "2X Forma Blueprint");
    expect(localizedRewardSpellings(forma!.name, (forma!.uniqueName as string) ?? null)).toEqual([
      "2X Forma (Schéma)",
    ]);
  });

  it("only ever adds entries that report the English name", () => {
    const pool = frenchPool();
    const names = new Set(english.map((item) => item.name));
    expect(pool.length).toBeGreaterThan(english.length);
    for (const entry of pool) expect(names.has(entry.name)).toBe(true);
  });
});

describe("French reward reads", () => {
  // How each reader returns the same French card: the French Windows engine,
  // the English one (wrong accents) and the Paddle strip (no accents, no dash).
  const reads: Array<[string, string]> = [
    ["NOVA PRIME - SYSTÈMES (SCHÉMA)", "Nova Prime Systems Blueprint"],
    ["NOVA PRIME - SYSTÉMES (SCHÉMA)", "Nova Prime Systems Blueprint"],
    ["Nova Prime Systemes Schema", "Nova Prime Systems Blueprint"],
    ["RHINO PRIME - CHÂSSIS", "Rhino Prime Chassis Blueprint"],
    ["Rhino Prime Chässis", "Rhino Prime Chassis Blueprint"],
    ["AKARIUS PRIME - CANON", "Akarius Prime Barrel"],
    ["LATRON PRIME - CROSSE", "Latron Prime Stock"],
    ["CALIBAN PRIME (SCHÉMA)", "Caliban Prime Blueprint"],
    ["ADAPTATEUR EXILUS POUR ARME (SCHÉMA)", "Exilus Weapon Adapter Blueprint"],
    ["BRISURE RIVEN", "Riven Sliver"],
  ];

  it.each(reads)("reads %s as %s", (read, expected) => {
    const hit = matchSingleRewardTextDetailed(read, frenchPool());
    expect(hit.item?.name).toBe(expected);
    expect(hit.confidence).toBeGreaterThanOrEqual(0.92);
  });

  it("keeps the counted and the bare Forma apart", () => {
    const pool = frenchPool();
    expect(matchSingleRewardTextDetailed("2 X FORMA (SCHÉMA)", pool).item?.name).toBe(
      "2X Forma Blueprint",
    );
    expect(matchSingleRewardTextDetailed("FORMA (SCHÉMA)", pool).item?.name).toBe(
      "Forma Blueprint",
    );
  });

  it("still reads English names from a French pool", () => {
    const hit = matchSingleRewardTextDetailed("Nova Prime Systems Blueprint", frenchPool());
    expect(hit.item?.name).toBe("Nova Prime Systems Blueprint");
    expect(hit.mode).toBe("exact");
  });

  describe("a Prime newer than the shipped dictionary", () => {
    // Corufell Prime reached the relics before DE's French names reached the build:
    // the pool knows it only by its English name.
    function poolWithNewPrime(): SortedItem[] {
      setGameLocale("fr");
      const fresh: SortedItem[] = [
        { name: "Corufell Prime Receiver", uniqueName: "/Test/NewPrime/Receiver" },
        { name: "Corufell Prime Blueprint", uniqueName: "/Test/NewPrime/Blueprint" },
        { name: "Corufell Prime Chassis Blueprint", uniqueName: "/Test/NewPrime/Chassis" },
      ];
      const spelling = (item: SortedItem) => item.ocrName || item.name;
      return withLocalizedRewardNames([...english, ...fresh]).sort(
        (a, b) => spelling(b).length - spelling(a).length,
      );
    }

    it.each([
      ["Corufell Prime Culasse", "Corufell Prime Receiver"],
      ["Corufell Prime-Culasse", "Corufell Prime Receiver"],
      ["CORUFELL PRIME - CULASSE", "Corufell Prime Receiver"],
      ["Corufell Prime (Schéma)", "Corufell Prime Blueprint"],
      ["CORUFELL PRIME - CHÂSSIS (SCHÉMA)", "Corufell Prime Chassis Blueprint"],
    ])("reads %s as %s instead of a look-alike", (read, expected) => {
      const hit = matchSingleRewardTextDetailed(read, poolWithNewPrime());
      expect(hit.item?.name).toBe(expected);
      expect(hit.confidence).toBeGreaterThanOrEqual(0.92);
    });
  });

  it("finds every French card in one reward band, in screen order", () => {
    const match = matchItemsDetailed(
      "RHINO PRIME - CHÂSSIS (SCHÉMA) AKARIUS PRIME - CANON LATRON PRIME - CROSSE FORMA (SCHÉMA)",
      0.74,
      frenchPool(),
    );
    expect(match.items.map((item) => item.name)).toEqual([
      "Rhino Prime Chassis Blueprint",
      "Akarius Prime Barrel",
      "Latron Prime Stock",
      "Forma Blueprint",
    ]);
  });
});
