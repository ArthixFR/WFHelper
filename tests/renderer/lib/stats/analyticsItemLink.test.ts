import { describe, expect, it } from "vitest";

import {
  createAnalyticsItemLabeler,
  createAnalyticsItemResolver,
} from "../../../../src/lib/stats/analyticsItemLink.js";
import type { ItemDbEntry } from "../../../../src/types/inventory.js";
import type { ItemDbLookup, WfmItemsLookup } from "../../../../src/types/ipc.js";
import type { RelicDatabase } from "../../../../src/types/relics.js";

const FORMA = "/Lotus/Types/Items/MiscItems/Forma";
const CELL = "/Lotus/Types/Items/MiscItems/OrokinCell";
const SERRATION = "/Lotus/Upgrades/Mods/Rifle/WeaponDamageAmountMod";

function entry(name: string): ItemDbEntry {
  return { name, category: "Misc" } as ItemDbEntry;
}

const itemDb: ItemDbLookup = {
  [FORMA]: entry("Forma"),
  [CELL]: entry("Orokin Cell"),
  [SERRATION]: entry("Serration"),
};

const wfmItems: WfmItemsLookup = {
  forma: { url_name: "forma", gameRef: FORMA },
  "orokin cell": { url_name: "orokin_cell", gameRef: CELL },
  // WFM's gameRef does not promise DE's casing, so this one differs from the key.
  serration: { url_name: "serration", gameRef: SERRATION.toLowerCase() },
  "mirage prime set": { url_name: "mirage_prime_set", gameRef: "/Lotus/Types/Absent" },
};

// @wfcd names the Intact relic "Lith M7 Intact" and DE suffixes it Bronze;
// warframe.market calls the same listing "Lith M7 Relic".
const LITH_M7_INTACT = "/Lotus/Types/Game/Projections/T1VoidProjectionBansheeMirageVaultBBronze";

const relicDb: RelicDatabase = {
  groups: {
    "Lith M7": {
      key: "Lith M7",
      name: "Lith M7",
      tier: "Lith",
      code: "M7",
      imageUrl: null,
      qualities: { intact: { uniqueName: LITH_M7_INTACT, rewards: [] } },
    },
  },
  byUniqueName: { [LITH_M7_INTACT]: { groupKey: "Lith M7", quality: "intact" } },
};

describe("analytics item link resolver", () => {
  it("takes an internal name straight from the item database", () => {
    expect(createAnalyticsItemResolver(itemDb, wfmItems, null)(FORMA, "Forma")).toBe(FORMA);
  });

  it("resolves a warframe.market slug through the catalog", () => {
    const resolve = createAnalyticsItemResolver(itemDb, wfmItems, null);
    expect(resolve("orokin_cell", "Orokin Cell")).toBe(CELL);
  });

  it("folds a lowercased display-name key into the slug it matches", () => {
    const resolve = createAnalyticsItemResolver(itemDb, wfmItems, null);
    expect(resolve("orokin cell", "Orokin Cell")).toBe(CELL);
  });

  it("falls back to the catalog name when the key resolves to nothing", () => {
    const resolve = createAnalyticsItemResolver(itemDb, wfmItems, null);
    expect(resolve("", "Forma")).toBe(FORMA);
  });

  it("folds a gameRef whose casing differs from the item-database key", () => {
    const resolve = createAnalyticsItemResolver(itemDb, wfmItems, null);
    expect(resolve("serration", "Serration")).toBe(SERRATION);
  });

  it("resolves a ranked row through its bare name", () => {
    const resolve = createAnalyticsItemResolver(itemDb, wfmItems, null);
    expect(resolve("serration (rank 10)", "Serration (Rank 10)")).toBe(SERRATION);
  });

  it("returns null for a riven roll and for a catalog entry the database lacks", () => {
    const resolve = createAnalyticsItemResolver(itemDb, wfmItems, null);
    expect(resolve("braton riven", "Braton Riven")).toBeNull();
    expect(resolve("mirage_prime_set", "Mirage Prime Set")).toBeNull();
  });

  it("keeps resolving the same keys after the lazy indices are built", () => {
    const resolve = createAnalyticsItemResolver(itemDb, wfmItems, null);
    expect(resolve("serration", "Serration")).toBe(SERRATION);
    expect(resolve("orokin_cell", "Orokin Cell")).toBe(CELL);
    expect(resolve("serration", "Serration")).toBe(SERRATION);
    expect(resolve("mirage_prime_set", "Mirage Prime Set")).toBeNull();
  });

  it("resolves a market relic name to the intact relic the database knows", () => {
    const resolve = createAnalyticsItemResolver(itemDb, wfmItems, relicDb);

    expect(resolve("lith_m7_relic", "Lith M7 Relic")).toBe(LITH_M7_INTACT);
    expect(resolve("lith_m7_relic", "Lith M7 Relic (Radiant)")).toBe(LITH_M7_INTACT);
  });

  it("leaves an unknown relic and a missing relic database alone", () => {
    expect(
      createAnalyticsItemResolver(itemDb, wfmItems, relicDb)("axi_z1_relic", "Axi Z1 Relic"),
    ).toBeNull();
    expect(
      createAnalyticsItemResolver(itemDb, wfmItems, null)("lith_m7_relic", "Lith M7 Relic"),
    ).toBeNull();
  });
});

describe("analytics item labels", () => {
  const RIVEN = "/Lotus/Upgrades/Mods/Randomized/RawRifleRandomMod";
  const db: ItemDbLookup = {
    ...itemDb,
    [SERRATION]: { ...entry("Serration"), displayName: "Dentelure" },
    [RIVEN]: { ...entry("Rifle Riven Mod"), displayName: "Mod Riven de Fusil" },
    [LITH_M7_INTACT]: entry("Lith M7 Intact"),
  };
  const wfm: WfmItemsLookup = {
    ...wfmItems,
    "rifle riven mod (veiled)": { url_name: "rifle_riven_mod_veiled", gameRef: RIVEN },
  };
  const label = createAnalyticsItemLabeler(
    db,
    relicDb,
    createAnalyticsItemResolver(db, wfm, relicDb),
  );

  it("shows the game-language name and leaves the rest as it is", () => {
    expect(label("serration", "Serration")).toBe("Dentelure");
    expect(label("forma", "Forma")).toBe("Forma");
    expect(label("braton riven", "Braton Riven")).toBe("Braton Riven");
  });

  it("keeps what the listing adds to the item's own name", () => {
    expect(label("rifle_riven_mod_veiled", "Rifle Riven Mod (Veiled)")).toBe(
      "Mod Riven de Fusil (Veiled)",
    );
  });

  it("names a relic without its refinement", () => {
    expect(label("lith_m7_relic", "Lith M7 Relic")).toBe("Lith M7 Relic");
  });

  it("names a relic the way the game language orders it", () => {
    const group = { ...relicDb.groups["Lith M7"], displayName: "Relique Lith M7" };
    const french: RelicDatabase = { ...relicDb, groups: { "Lith M7": group } };
    const resolve = createAnalyticsItemResolver(db, wfm, french);
    expect(createAnalyticsItemLabeler(db, french, resolve)("lith_m7_relic", "Lith M7 Relic")).toBe(
      "Relique Lith M7",
    );
  });
});
