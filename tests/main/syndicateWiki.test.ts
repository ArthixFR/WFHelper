import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { DEFAULT_GAME_LOCALE, setGameLocale } from "../../services/gameLocale";
import { buildDatabase, lookupItem, toIconMirrorUrl } from "../../services/itemDatabase";
import * as bundled from "../../services/bundledGameData";
import { packIconSource } from "../../services/itemIconFallbacks";
import * as publicExportSource from "../../services/publicExportSource";
import type { ISyndicate } from "warframe-public-export-plus";
import { getSyndicateWiki } from "../../services/syndicateWiki";
import { SYNDICATE_RANKS } from "../../src/data/syndicateRanks";

const portrait = "/Lotus/Types/Items/ShipDecos/ZarimanApartment/ZARxMomPortrait";

beforeAll(() => buildDatabase());
afterEach(() => setGameLocale(DEFAULT_GAME_LOCALE));

function entry(tag: string) {
  return getSyndicateWiki().syndicates.find((s) => s.tag === tag)!;
}

function offering(tag: string, itemType: string) {
  return entry(tag).offerings.find((o) => o.itemType === itemType);
}

it("groups the planner rows and adds rankless and milestone syndicates", () => {
  const wiki = getSyndicateWiki();
  expect(wiki.locale).toBe("en");
  expect(wiki.vendors).toEqual([]);
  expect(wiki.syndicates.map((s) => s.tag)).toEqual([
    ...SYNDICATE_RANKS.filter((s) => s.kind !== "other").map((s) => s.tag),
    "ConclaveSyndicate",
    "LibrarySyndicate",
    "KahlSyndicate",
    "NightcapJournalSyndicate",
  ]);
  expect(entry("ArbitersSyndicate")).toMatchObject({
    kind: "aligned",
    dailyField: "DailyAffiliation",
    name: "Arbiters of Hexis",
  });
  expect(entry("ArbitersSyndicate").ranks[0]).toMatchObject({
    level: -2,
    minStanding: -71000,
    maxStanding: -27000,
  });
  expect(
    entry("ArbitersSyndicate").offerings.find((o) => o.itemType.endsWith("/SyndicateArmorPackAH")),
  ).toMatchObject({
    name: "Hexis Armor Set",
    category: "cosmetics",
    requiredRank: 5,
    standingCost: 125000,
  });
  expect(entry("CetusSyndicate")).toMatchObject({
    kind: "openWorld",
    colour: "#f7facb",
    backgroundColour: "#b3371a",
    tradeInsCappedByDailyLimit: true,
  });
  expect(entry("CetusSyndicate").ranks[4]).toMatchObject({
    title: "KIN",
    perks: expect.any(String),
    sigilUrl: expect.stringContaining("https://browse.wf/Lotus/"),
  });
  expect(entry("ConclaveSyndicate").kind).toBe("other");
  expect(entry("TauFornaxSyndicate")).toMatchObject({
    community: true,
    kind: "openWorld",
    dailyBin: null,
    name: "Fornax Alliance",
    colour: null,
    iconPath: null,
    description: null,
    offerings: [],
    tradeIns: [],
  });
  expect(entry("TauFornaxSyndicate").ranks).toHaveLength(5);
});

it("keeps Simaris rankless and suppresses standing for both milestone ladders", () => {
  const simaris = entry("LibrarySyndicate");
  expect(simaris).toMatchObject({
    kind: "rankless",
    dailyField: "DailyAffiliationLibrary",
    dailyBin: "LIBRARY",
    ranks: [],
    tradeInsCappedByDailyLimit: false,
    tradeIns: [
      { itemType: "/Lotus/Types/Items/SyndicateDogTags/UniversalSyndicateDogTag", standing: 1000 },
    ],
  });
  expect(simaris.offerings).toHaveLength(103);
  expect(simaris.offerings[0]).toMatchObject({
    standingCost: 0,
    creditsCost: 5000,
    requiredRank: null,
  });
  for (const tag of ["KahlSyndicate", "NightcapJournalSyndicate"]) {
    const row = entry(tag);
    expect(row).toMatchObject({ kind: "milestone", dailyBin: "KAHL", dailyField: null });
    expect(row.ranks).toHaveLength(5);
    for (const rank of row.ranks)
      expect(rank).toMatchObject({ minStanding: null, maxStanding: null });
  }
});

it("caches full wiki data by game language", () => {
  const english = getSyndicateWiki();
  setGameLocale("ko");
  expect(entry("ArbitersSyndicate").name).toBe("아비터즈 오브 헥시스");
  expect(entry("SteelMeridianSyndicate").ranks[0].title).toBe("적");
  expect(entry("LibrarySyndicate").tradeIns[0].name).not.toBe(
    english.syndicates.find((s) => s.tag === "LibrarySyndicate")!.tradeIns[0].name,
  );
  setGameLocale("en");
  expect(getSyndicateWiki()).toBe(english);
});

it("refreshes cached item names and icons after an item database rebuild", () => {
  expect(offering("ZarimanSyndicate", portrait)).toMatchObject({ iconUrl: null });
  const before = getSyndicateWiki();
  const icon = "/Lotus/Interface/Icons/TestPortrait.png";
  const overlay = vi.spyOn(publicExportSource, "getOverlay").mockReturnValue({
    exports: { ExportCustoms: { [portrait]: { name: "Test Portrait", icon } } },
    images: null,
  });
  try {
    buildDatabase();
    const after = getSyndicateWiki();
    expect(after).not.toBe(before);
    expect(offering("ZarimanSyndicate", portrait)).toMatchObject({
      name: "Test Portrait",
      iconUrl: toIconMirrorUrl("https://browse.wf" + icon),
    });
    expect(getSyndicateWiki()).toBe(after);
  } finally {
    overlay.mockRestore();
    buildDatabase();
  }
});

it("resolves cosmetic icons from the shared item database", () => {
  for (const id of ["SmokeEphemera", "ArchonShardEphemera"])
    expect(lookupItem("/Lotus/Upgrades/Skins/Effects/" + id)?.imageUrl).toBeTruthy();
  expect(
    entry("LibrarySyndicate").offerings.find((o) => o.itemType.endsWith("/LibrarianHelios")),
  ).toMatchObject({ category: "cosmetics", iconUrl: expect.any(String) });
});

it("serves mirrored pack art through the wiki fallback", () => {
  const itemType = "/Lotus/Types/Packages/SyndicateArmorPackSM";
  const pack = offering("SteelMeridianSyndicate", itemType);
  const source = packIconSource("/Lotus/Types/StoreItems/Packages/SyndicateArmorPackSM");
  expect(source).toEqual(expect.any(String));
  expect(pack?.iconUrl).toBe(toIconMirrorUrl(source));
});

it.each([
  [
    "LibrarySyndicate",
    "/Lotus/Types/BoosterPacks/SingleSentinelRandomArtifact",
    "/Lotus/Upgrades/Mods/Randomized/RawSentinelWeaponRandomMod",
  ],
  [
    "QuillsSyndicate",
    "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpBlueprint",
    "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon",
  ],
])("borrows the donor icon for %s offering %s", (tag, itemType, donor) => {
  const icon = lookupItem(donor)?.imageUrl;
  expect(icon).toEqual(expect.any(String));
  expect(offering(tag, itemType)?.iconUrl).toBe(icon);
});

it("includes every favour and trade-in and tracks missing art by base path", () => {
  const data = bundled.readPepExport("ExportSyndicates") as Record<string, ISyndicate>;
  const missing = new Set<string>();
  for (const row of getSyndicateWiki().syndicates) {
    expect(row.offerings.map((o) => o.storeItem)).toEqual(
      (data[row.tag]?.favours ?? []).map((f) => f.storeItem),
    );
    expect(row.tradeIns.map((o) => o.itemType)).toEqual(
      (data[row.tag]?.medallions ?? []).map((m) => m.itemType),
    );
    for (const item of [...row.offerings, ...row.tradeIns]) {
      expect(item.name.trim(), item.itemType).toBeTruthy();
      if (!item.iconUrl) missing.add(item.itemType);
    }
  }
  expect([...missing].sort()).toEqual([
    "/Lotus/Types/Items/ShipDecos/ZarimanApartment/ZARxMomPortrait",
    "/Lotus/Types/Keys/SyndicateCacheHuntBaseKeyItem",
    "/Lotus/Types/StoreItems/SlotItems/PvPLoadoutSlotItem",
  ]);
});

it("keeps planner ranks available when the export cannot be read", () => {
  setGameLocale("de");
  const read = vi.spyOn(bundled, "readPepExport").mockImplementationOnce(() => {
    throw new Error("unreadable");
  });
  try {
    expect(entry("CetusSyndicate").ranks).toHaveLength(5);
    expect(entry("CetusSyndicate").offerings).toEqual([]);
    expect(entry("LibrarySyndicate")).toMatchObject({
      name: "Cephalon Simaris",
      dailyBin: null,
      dailyField: "DailyAffiliationLibrary",
    });
    expect(entry("KahlSyndicate")).toMatchObject({ dailyBin: null, dailyField: null });
  } finally {
    read.mockRestore();
  }
});
