import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("../../services/wfmCatalog", () => ({
  lookupByName: vi.fn(),
}));

import { parseTradedItemName, withTradedItemRank } from "../../config/shared/tradeItemName";
import {
  englishTradedName,
  lookupTradedCatalogItem,
  withCatalogItemNames,
} from "../../services/tradeItemName";
import * as wfmCatalog from "../../services/wfmCatalog";

const mockLookupByName = vi.mocked(wfmCatalog.lookupByName);

describe("parseTradedItemName", () => {
  it("leaves plain names untouched", () => {
    expect(parseTradedItemName("Ash Prime Chassis")).toEqual({
      baseName: "Ash Prime Chassis",
      rank: null,
      riven: null,
    });
  });

  it("strips the rank suffix off mods and arcanes", () => {
    expect(parseTradedItemName("Serration (RANK 10)")).toEqual({
      baseName: "Serration",
      rank: 10,
      riven: null,
    });
    expect(parseTradedItemName("Arcane Energize (RANK 0)")).toEqual({
      baseName: "Arcane Energize",
      rank: 0,
      riven: null,
    });
  });

  it("reads the rank whatever case the dialog wrote it in", () => {
    expect(parseTradedItemName("Magus Elevate (Rank 3)")).toEqual({
      baseName: "Magus Elevate",
      rank: 3,
      riven: null,
    });
  });

  it("reports no rank for a name that carries no suffix at all", () => {
    expect(parseTradedItemName("Arcane Energize")).toEqual({
      baseName: "Arcane Energize",
      rank: null,
      riven: null,
    });
  });

  it("splits an unveiled riven into weapon and roll name", () => {
    expect(parseTradedItemName("Rubico Visio-Critatis (RIVEN RANK 8)")).toEqual({
      baseName: "Rubico Visio-Critatis",
      rank: 8,
      riven: { weapon: "Rubico", suffix: "Visio-Critatis" },
    });
  });

  it("keeps multi-word weapon names on the weapon side", () => {
    expect(parseTradedItemName("Kuva Bramma Croni-Tempis (RIVEN RANK 0)").riven).toEqual({
      weapon: "Kuva Bramma",
      suffix: "Croni-Tempis",
    });
  });

  it("treats veiled rivens as ordinary market items", () => {
    expect(parseTradedItemName("Rifle Riven Mod (RIVEN RANK 0)").riven).toBeNull();
  });

  it("drops non-rank suffixes without inventing a rank", () => {
    expect(parseTradedItemName("Mortus Lungfish (A)")).toEqual({
      baseName: "Mortus Lungfish",
      rank: null,
      riven: null,
    });
  });

  it("keeps the name when the parens are the whole string", () => {
    expect(parseTradedItemName("(RANK 3)").baseName).toBe("(RANK 3)");
  });
});

describe("withTradedItemRank", () => {
  it("adds, replaces and drops the tag", () => {
    expect(withTradedItemRank("Arcane Energize", 5)).toBe("Arcane Energize (RANK 5)");
    expect(withTradedItemRank("Vicious Bond (RARE RANK 0)", 3)).toBe("Vicious Bond (RANK 3)");
    expect(withTradedItemRank("Vicious Bond (RARE RANK 0)", null)).toBe("Vicious Bond");
    expect(withTradedItemRank("Mortus Lungfish (A)", null)).toBe("Mortus Lungfish (A)");
  });
});

describe("lookupTradedCatalogItem", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockLookupByName.mockReturnValue(null);
  });

  it("looks the item up without its rank suffix", () => {
    lookupTradedCatalogItem("Primed Flow (RANK 10)");
    expect(mockLookupByName).toHaveBeenCalledWith("Primed Flow");
  });

  it("retries without the blueprint wording", () => {
    lookupTradedCatalogItem("Ash Prime Chassis Blueprint");
    expect(mockLookupByName).toHaveBeenNthCalledWith(1, "Ash Prime Chassis Blueprint");
    expect(mockLookupByName).toHaveBeenNthCalledWith(2, "Ash Prime Chassis");
  });
});

describe("englishTradedName", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockLookupByName.mockReturnValue(null);
  });

  it.each([
    ["Arcane Tonnerre de Feu", "Arcane Hot Shot"],
    ["Ash Prime - Châssis", "Ash Prime Chassis"],
    ["Ash Prime - Châssis (Schéma)", "Ash Prime Chassis Blueprint"],
    ["Ash Prime (Schéma)", "Ash Prime Blueprint"],
    ["Relique Axi A12", "Axi A12 Relic"],
    ["Relique Requiem IV", "Requiem IV Relic"],
    ["Mod Riven de Fusil", "Rifle Riven Mod"],
    ["Flux Accru (RANG 10)", "Primed Flow (RANK 10)"],
    ["Rubico Visi-critatis (RIVEN RANG 8)", "Rubico Visi-critatis (RIVEN RANK 8)"],
  ])("reads the French %s as %s", (french, english) => {
    expect(englishTradedName(french, "fr")).toBe(english);
  });

  it("leaves a name nothing knows, and every English name, as it came", () => {
    expect(englishTradedName("Objet Inconnu", "fr")).toBe("Objet Inconnu");
    expect(englishTradedName("Flux Accru", "en")).toBe("Flux Accru");
  });

  it("settles a name two items share by the one that can be traded", () => {
    expect(englishTradedName("Châtiment", "fr")).toBe("Châtiment");
    mockLookupByName.mockImplementation((name) =>
      name === "Retribution" ? ({ url_name: "retribution" } as never) : null,
    );
    expect(englishTradedName("Châtiment", "fr")).toBe("Retribution");
  });

  it("translates every item of a trade and keeps the rest of it", () => {
    const trade = {
      locale: "fr" as const,
      partner: "BuyerName",
      items: [{ displayName: "Lien Vicieux", count: 2 }],
    };
    expect(withCatalogItemNames(trade)).toEqual({
      locale: "fr",
      partner: "BuyerName",
      items: [{ displayName: "Vicious Bond", count: 2 }],
    });
  });
});

describe("withCatalogItemNames arcane ranks", () => {
  const names = (displayName: string) =>
    withCatalogItemNames({ locale: "en" as const, items: [{ displayName }] }).items[0].displayName;

  beforeEach(() => {
    vi.resetAllMocks();
    mockLookupByName.mockImplementation((name) => {
      if (name === "Arcane Energize") {
        return { gameRef: "/Lotus/Upgrades/CosmeticEnhancers/Utility/EnergyOnPickup" } as never;
      }
      return name === "Serration" ? ({ gameRef: "/Lotus/Upgrades/Mods/Rifle/X" } as never) : null;
    });
  });

  it("tags an arcane logged without diamonds as rank 0", () => {
    expect(names("Arcane Energize")).toBe("Arcane Energize (RANK 0)");
    expect(names("Arcane Energize (RANK 5)")).toBe("Arcane Energize (RANK 5)");
  });

  it("claims no rank for anything else", () => {
    expect(names("Serration")).toBe("Serration");
    expect(names("Forma")).toBe("Forma");
  });
});
