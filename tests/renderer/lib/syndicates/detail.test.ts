import { describe, expect, it } from "vitest";
import type {
  SyndicateOffering,
  SyndicateVendor,
  SyndicateWikiEntry,
} from "../../../../config/shared/syndicateWikiTypes.js";
import { SYNDICATE_RANKS } from "../../../../src/data/syndicateRanks.js";
import {
  alignmentOf,
  cadenceLabel,
  dailyCapInfo,
  detailSections,
  earningKey,
  filterOfferings,
  groupOfferingsByRank,
  isOwned,
  offeringTypeCounts,
  ownedCount,
  tradeInRows,
  tradeInTotal,
  vendorGroupTiming,
  vendorsFor,
} from "../../../../src/lib/syndicates/detail.js";
import { buildSyndicateCard } from "../../../../src/lib/syndicates/overview.js";

const midnight = Date.UTC(2026, 11, 12);
const now = midnight + 3600000;
const icon = { iconUrl: null, iconFallbackUrl: null };
const mod: SyndicateOffering = {
  ...icon,
  itemType: "/Lotus/Mod",
  storeItem: "/Lotus/StoreItems/Mod",
  name: "Sample Mod",
  category: "mods",
  standingCost: 100,
  creditsCost: 0,
  requiredRank: 2,
};
const free: SyndicateOffering = {
  ...mod,
  itemType: "/Lotus/Tag",
  name: "Tag",
  category: "resources",
  requiredRank: null,
};
const first = { ...mod, name: "Another mod", requiredRank: 1 };
const items = [mod, free, first];
const library: SyndicateWikiEntry = {
  tag: "LibrarySyndicate",
  name: "Simaris",
  kind: "rankless",
  description: null,
  wikiPage: "Simaris",
  community: false,
  colour: null,
  backgroundColour: null,
  iconPath: null,
  dailyBin: null,
  dailyField: "DailyAffiliationLibrary",
  tradeIns: [],
  tradeInsCappedByDailyLimit: false,
  offerings: items,
  ranks: [],
};
const kahl: SyndicateWikiEntry = {
  ...library,
  tag: "KahlSyndicate",
  kind: "milestone",
  dailyField: null,
  offerings: [],
};
const vendor: SyndicateVendor = {
  id: "a",
  name: "Chipper",
  live: false,
  syndicateTag: kahl.tag,
  groups: [],
};
const vendors = [vendor, { ...vendor, id: "b", syndicateTag: null }, { ...vendor, id: "c" }];

it("uses sourced earning instructions and falls back to the syndicate kind", () => {
  expect(earningKey(library)).toBe("syndicates.earn.LibrarySyndicate");
  expect(earningKey(kahl)).toBe("syndicates.earn.KahlSyndicate");
  expect(earningKey({ tag: "HighMoonSyndicate", kind: "openWorld" })).toBe(
    "syndicates.earn.kind.openWorld",
  );
  expect(earningKey({ tag: "RedVeilSyndicate", kind: "aligned" })).toBe(
    "syndicates.earn.kind.aligned",
  );
});

it("keeps the rankless explainer, hides empty offerings and matches only linked manifests", () => {
  expect(detailSections(library, vendors)).toEqual(["overview", "ranks", "offerings"]);
  expect(detailSections(kahl, vendors)).toEqual(["overview", "ranks", "vendor"]);
  expect(detailSections(kahl, [])).toEqual(["overview", "ranks"]);
  expect(vendorsFor({ vendors }, kahl.tag)).toEqual([vendor, vendors[2]]);
  expect(vendorsFor({ vendors }, library.tag)).toEqual([]);
});

describe("offerings", () => {
  const filters = {
    query: " ",
    rank: "all",
    type: "all",
    hideOwned: false,
    isOwned: (item: SyndicateOffering) => item === mod,
  } as const;
  const ranks = [1, 2].map((level) => ({
    level,
    title: "TRUSTED",
    minStanding: null,
    maxStanding: null,
    perks: null,
    sigilUrl: null,
    sigilFallbackUrl: null,
  }));
  it("combines name, category, exact rank and ownership filters", () => {
    expect(filterOfferings(items, filters)).toEqual(items);
    expect(
      filterOfferings(items, { ...filters, query: " MOd ", type: "mods", hideOwned: true }),
    ).toEqual([first]);
    expect(filterOfferings(items, { ...filters, type: "resources" })).toEqual([free]);
    expect(filterOfferings(items, { ...filters, rank: 2 })).toEqual([mod]);
    expect(filterOfferings(items, { ...filters, rank: null })).toEqual([free]);
    expect(filterOfferings(items, { ...filters, rank: 0 })).toEqual([]);
    expect(filterOfferings(items, { ...filters, query: "missing" })).toEqual([]);
    expect(offeringTypeCounts(items)).toEqual({ mods: 2, resources: 1 });
    expect(offeringTypeCounts([])).toEqual({});
  });
  it("starts with unrestricted items and dims only unmet ranks", () => {
    expect(groupOfferingsByRank(items, ranks, 1)).toEqual([
      { rank: null, title: null, locked: false, items: [free] },
      { rank: 1, title: "Trusted", locked: false, items: [first] },
      { rank: 2, title: "Trusted", locked: true, items: [mod] },
    ]);
    expect(groupOfferingsByRank(items, ranks, -2).map((g) => g.locked)).toEqual([
      false,
      true,
      true,
    ]);
    for (const rank of [null, 5])
      expect(groupOfferingsByRank(items, ranks, rank).every((g) => !g.locked)).toBe(true);
    expect(groupOfferingsByRank([], ranks, null)).toEqual([]);
  });
  it("keeps Simaris in one unheaded group in catalogue order", () => {
    expect(groupOfferingsByRank(items, library.ranks, 0)).toEqual([
      { rank: null, title: null, locked: false, items },
    ]);
  });
});

describe("ownership and trade-ins", () => {
  const inv = {
    MiscItems: [
      { ItemType: free.itemType, ItemCount: 3 },
      { ItemType: free.itemType, ItemCount: 2 },
    ],
    Recipes: [{ ItemType: "bp", ItemCount: 2 }],
    Upgrades: [{ ItemType: mod.itemType }],
    RawUpgrades: [{ ItemType: mod.itemType, ItemCount: 3 }],
    LongGuns: [{ ItemType: "gear", ItemCount: 7 }, { ItemType: "gear" }],
    FlavourItems: [{ ItemType: "skin" }, { ItemType: "empty", Count: 0 }],
    Arcanes: [{ ItemType: "arcane", Count: 2 }],
    LevelKeys: [{ ItemType: "key" }],
  };
  it("counts stacks and individual copies by inventory path", () => {
    expect(ownedCount(null, mod.itemType)).toBe(0);
    expect(isOwned(null, mod)).toBe(false);
    expect(isOwned(inv, mod)).toBe(true);
    expect(isOwned(inv, { ...mod, itemType: "missing" })).toBe(false);
    expect(ownedCount(inv, mod.storeItem)).toBe(4);
    expect(ownedCount(inv, "bp")).toBe(2);
    expect(ownedCount(inv, "gear")).toBe(2);
    expect(ownedCount(inv, "skin")).toBe(1);
    expect(ownedCount(inv, "empty")).toBe(0);
    expect(ownedCount(inv, "arcane")).toBe(2);
    expect(ownedCount(inv, "key")).toBe(1);
  });
  it("distinguishes unknown trade-in worth from zero", () => {
    const trades = [
      { ...icon, itemType: free.itemType, name: "Tag", standing: 100 },
      { ...icon, itemType: "other", name: "Other", standing: 25 },
    ];
    const rows = tradeInRows(trades, {
      MiscItems: [...inv.MiscItems, { ItemType: "other", ItemCount: 2 }],
    });
    expect(rows[0]).toEqual({ ...trades[0], owned: 5, worth: 500 });
    expect(tradeInTotal(rows)).toBe(550);
    expect(tradeInTotal(tradeInRows(trades, {}))).toBe(0);
    expect(tradeInRows(trades, null)[0]).toMatchObject({ owned: null, worth: null });
    expect(tradeInTotal(tradeInRows(trades, null))).toBeNull();
    expect(tradeInTotal([])).toBeNull();
  });
});

it("uses today's shared or individual allowance even before joining", () => {
  const aligned: SyndicateWikiEntry = {
    ...library,
    kind: "aligned",
    tag: "NewLokaSyndicate",
    dailyField: "DailyAffiliation",
  };
  const inv = { PlayerLevel: 15, DailyAffiliation: 0, DailyAffiliationLibrary: 600 };
  const resetAt = Date.UTC(2026, 11, 13);
  expect(dailyCapInfo(aligned, inv, midnight, midnight)).toEqual({
    shared: true,
    cap: 23500,
    remaining: 0,
    resetAt,
  });
  expect(dailyCapInfo(library, inv, now, now)).toEqual({
    shared: false,
    cap: 23500,
    remaining: 600,
    resetAt,
  });
  for (const entry of [library, aligned]) {
    expect(dailyCapInfo(entry, inv, now, midnight - 1)?.remaining).toBe(23500);
    expect(dailyCapInfo(entry, inv, now, null)?.remaining).toBe(23500);
  }
  expect(dailyCapInfo(library, null, now)).toEqual({
    shared: false,
    cap: null,
    remaining: null,
    resetAt,
  });
  expect(dailyCapInfo(kahl, inv, now)).toBeNull();
});

it("exposes the inventory reward through the existing Simaris card", () => {
  const inv = {
    Affiliations: [{ Tag: library.tag }],
    LibraryAvailableDailyTaskInfo: {
      EnemyTypes: ["ChargerAvatar"],
      ScansRequired: 4,
      RewardStanding: 7500,
    },
  };
  expect(buildSyndicateCard(library, inv, now, { mtime: now })).toMatchObject({
    target: { rewardStanding: 7500 },
  });
});

it("distinguishes static, unanchored, and strictly future weekly rotations", () => {
  const fixed = { kind: "static" } as const;
  expect(vendorGroupTiming(fixed, now)).toEqual(fixed);
  expect(cadenceLabel(fixed)).toEqual(fixed);
  for (const periodHours of [8, 24, 168]) {
    const cadence = { kind: "rotating", periodHours, anchor: null } as const;
    expect(vendorGroupTiming(cadence, now)).toEqual({
      kind: "rotating",
      periodHours,
      nextAt: null,
    });
    expect(cadenceLabel(cadence)).toEqual(
      periodHours === 24 ? { kind: "daily" } : { kind: "hours", periodHours },
    );
  }
  const weekly = { kind: "rotating", periodHours: 168, anchor: "2026-12-14T00:00:00Z" } as const;
  expect(cadenceLabel(weekly)).toEqual({ kind: "weekly" });
  expect(cadenceLabel({ ...weekly, anchor: "2026-12-15T00:00:00Z" })).toEqual({
    kind: "hours",
    periodHours: 168,
  });
  expect(vendorGroupTiming(weekly, Date.parse(weekly.anchor))).toEqual({
    kind: "rotating",
    periodHours: 168,
    nextAt: Date.UTC(2026, 11, 21),
  });
});

it("maps the six daily affiliation tags to their allied, opposed and enemy tags", () => {
  const aligned = SYNDICATE_RANKS.filter((row) => row.dailyField === "DailyAffiliation").map(
    (row) => row.tag,
  );
  const relationships = [
    ["SteelMeridian", "RedVeil", "NewLoka", "Perrin"],
    ["Arbiters", "CephalonSuda", "Perrin", "RedVeil"],
    ["CephalonSuda", "Arbiters", "RedVeil", "NewLoka"],
    ["Perrin", "NewLoka", "Arbiters", "SteelMeridian"],
    ["RedVeil", "SteelMeridian", "CephalonSuda", "Arbiters"],
    ["NewLoka", "Perrin", "SteelMeridian", "CephalonSuda"],
  ];
  expect(aligned).toHaveLength(6);
  for (const [tag, allied, opposed, enemy] of relationships) {
    expect(aligned).toContain(tag + "Syndicate");
    expect(alignmentOf(tag + "Syndicate")).toEqual({
      allied: allied + "Syndicate",
      opposed: opposed + "Syndicate",
      enemy: enemy + "Syndicate",
    });
  }
  expect(alignmentOf(library.tag)).toBeNull();
  expect(alignmentOf("constructor")).toBeNull();
});
