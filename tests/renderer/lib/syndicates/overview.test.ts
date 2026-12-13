import { describe, expect, it } from "vitest";
import type { SyndicateWikiEntry } from "../../../../config/shared/syndicateWikiTypes.js";
import { SYNDICATE_RANKS } from "../../../../src/data/syndicateRanks.js";
import {
  alignedPoolStrip,
  buildSyndicateCard,
  filterSyndicates,
  tabCounts,
  tabOf,
} from "../../../../src/lib/syndicates/overview.js";

const midnight = Date.UTC(2026, 11, 12);
const now = midnight + 3600000;
const fresh = { mtime: midnight };

function entry(tag: string, name: string, kind: SyndicateWikiEntry["kind"]): SyndicateWikiEntry {
  const meta = SYNDICATE_RANKS.find((row) => row.tag === tag);
  const ranks = (meta?.titles ?? []).map(({ level, name, minStanding, maxStanding }) => ({
    level,
    title: name,
    minStanding,
    maxStanding,
    perks: null,
    sigilUrl: null,
  }));
  return {
    tag,
    name,
    kind,
    description: "First sentence. Second sentence.",
    wikiPage: name,
    colour: null,
    backgroundColour: null,
    iconPath: null,
    community: false,
    dailyBin: meta?.dailyBin ?? null,
    dailyField: kind === "rankless" ? "DailyAffiliationLibrary" : (meta?.dailyField ?? null),
    ranks:
      kind === "milestone"
        ? Array.from({ length: 5 }, (_, i) => ({
            level: i + 1,
            title: String(i + 1),
            minStanding: null,
            maxStanding: null,
            perks: null,
            sigilUrl: null,
          }))
        : ranks,
    tradeIns: [],
    offerings: [],
    tradeInsCappedByDailyLimit: false,
  };
}

const loka = entry("NewLokaSyndicate", "New Loka", "aligned");
const ostrons = entry("CetusSyndicate", "Ostrons", "openWorld");
const conclave = entry("ConclaveSyndicate", "Conclave", "other");
const library = entry("LibrarySyndicate", "Céphalon Simaris", "rankless");
const kahl = entry("KahlSyndicate", "Kahl's Garrison", "milestone");
const nightcap = entry("NightcapJournalSyndicate", "Nightcap", "milestone");
const entries = [loka, ostrons, conclave, library, kahl, nightcap];

describe("tabs and localized search", () => {
  it("groups both special kinds with Other and retains data order", () => {
    expect(entries.map(tabOf)).toEqual([
      "aligned",
      "openWorlds",
      "other",
      "other",
      "other",
      "other",
    ]);
    expect(tabCounts(entries)).toEqual({ aligned: 1, openWorlds: 1, other: 4 });
    expect(tabCounts([])).toEqual({ aligned: 0, openWorlds: 0, other: 0 });
    expect(filterSyndicates(entries, "other", "  ")).toEqual(entries.slice(2));
    expect(filterSyndicates(entries, "aligned", "")).toEqual([loka]);
  });
  it("searches across tabs by name only", () => {
    expect(filterSyndicates(entries, "other", " CEPHa ")).toEqual([library]);
    expect(filterSyndicates(entries, "aligned", "on")).toEqual([ostrons, conclave, library, kahl]);
    expect(filterSyndicates(entries, "other", "Cetus")).toEqual([]);
  });
});

describe("overview cards", () => {
  it("shows only wiki facts and positive rank counts without inventory", () => {
    for (const row of entries) {
      const card = buildSyndicateCard(row, null, now);
      expect(card).toMatchObject({
        kind: "wiki",
        name: row.name,
        description: row.description,
        rankCount: row === library ? 0 : 5,
        daily: null,
      });
      expect(card).not.toHaveProperty("standing");
      expect(card).not.toHaveProperty("level");
    }
  });
  it("provides sigils, theme fallbacks, and initials for missing artwork", () => {
    const card = buildSyndicateCard(loka, null, now);
    expect(card.sigilUrl).toContain("NewLokaSyndicate");
    expect(card).toMatchObject({
      monogram: "NL",
      colour: "var(--text-muted)",
      backgroundColour: "var(--ui-panel-bg)",
    });
    expect(
      buildSyndicateCard(
        { ...ostrons, tag: "Unknown", colour: "#abcdef", backgroundColour: "#111111" },
        null,
        now,
      ),
    ).toMatchObject({
      monogram: "O",
      sigilUrl: null,
      colour: "#abcdef",
      backgroundColour: "#111111",
    });
    expect(buildSyndicateCard(kahl, null, now).monogram).toBe("KG");
  });
  it.each(entries)("distinguishes missing membership for $tag from rank zero", (row) => {
    const card = buildSyndicateCard(row, { Affiliations: [] }, now);
    expect(card.kind).toBe("notJoined");
    expect(card).not.toHaveProperty("fraction");
  });
  it("uses the full neutral band and no individual pool for aligned cards", () => {
    expect(
      buildSyndicateCard(
        loka,
        { Affiliations: [{ Tag: loka.tag, Standing: 0 }], DailyAffiliation: 0 },
        now,
        fresh,
      ),
    ).toMatchObject({
      kind: "ranked",
      level: 0,
      title: null,
      neutral: true,
      tierStart: -5000,
      tierEnd: 5000,
      fraction: 0.5,
      nextLevel: 1,
      standingToNext: 5000,
      daily: null,
    });
  });
  it("advances negative ranks toward neutral", () => {
    expect(
      buildSyndicateCard(
        loka,
        { Affiliations: [{ Tag: loka.tag, Title: -1, Standing: -16000 }] },
        now,
      ),
    ).toMatchObject({
      level: -1,
      title: "Condemned",
      neutral: false,
      negative: true,
      standing: -16000,
      fraction: 0.5,
      nextLevel: 0,
      standingToNext: 11000,
    });
  });
  it("uses the localized ladder and clamps a completed tier", () => {
    const ranks = conclave.ranks.map((rank) => ({ ...rank, title: "Localized" }));
    expect(
      buildSyndicateCard(
        { ...conclave, ranks, dailyField: null },
        { Affiliations: [{ Tag: conclave.tag, Title: 1, Standing: 28000 }] },
        now,
      ),
    ).toMatchObject({
      kind: "ranked",
      title: "Localized",
      negative: false,
      maxRank: false,
      nextLevel: 2,
      standingToNext: 0,
      fraction: 1,
      daily: null,
    });
  });
  it("measures rank progress from the tier floor, and top rank from zero", () => {
    const card = (Title: number, Standing: number) =>
      buildSyndicateCard(ostrons, { Affiliations: [{ Tag: ostrons.tag, Title, Standing }] }, now);
    expect(card(2, 49000)).toMatchObject({ fraction: 0.5, nextLevel: 3, standingToNext: 22000 });
    expect(card(5, 186000)).toMatchObject({
      maxRank: true,
      title: "KIN",
      tierEnd: 372000,
      fraction: 0.5,
      nextLevel: null,
      standingToNext: 0,
    });
  });
  it.each([kahl, nightcap])("shows mission ranks alone for $tag", (row) => {
    const card = buildSyndicateCard(
      row,
      { Affiliations: [{ Tag: row.tag, Title: 4, Standing: 10 }] },
      now,
    );
    expect(card).toMatchObject({ kind: "milestone", level: 4, rankCount: 5, daily: null });
    expect(card).not.toHaveProperty("fraction");
    expect(card).not.toHaveProperty("standing");
  });
  it("separates the Simaris balance, daily pool and today's synthesis target", () => {
    const offer = { EnemyTypes: ["ChargerAvatar"], ScansRequired: 4 };
    const inv = {
      Affiliations: [{ Tag: library.tag, Standing: 62500 }],
      DailyAffiliationLibrary: 600,
      LibraryAvailableDailyTaskInfo: offer,
    };
    const card = buildSyndicateCard(library, inv, now, fresh);
    expect(card).toMatchObject({
      kind: "rankless",
      standing: 62500,
      cap: 125000,
      fraction: 0.5,
      daily: { remaining: 600 },
      scanStatus: "notAccepted",
      target: { enemyName: null, scans: null, scansRequired: 4, accepted: false },
    });
    expect(card).not.toHaveProperty("level");
    expect(
      buildSyndicateCard(
        library,
        { ...inv, LibraryActiveDailyTaskInfo: { ...offer, Scans: 0 } },
        now,
        fresh,
      ),
    ).toMatchObject({ scanStatus: "accepted" });
    expect(
      buildSyndicateCard(
        library,
        { ...inv, LibraryActiveDailyTaskInfo: { ...offer, Scans: 3 } },
        now,
        { ...fresh, lookup: () => ({ name: "Charger" }) },
      ),
    ).toMatchObject({
      scanStatus: "scanned",
      target: { enemyName: "Charger", scans: 3, scansRequired: 4, accepted: true },
    });
    expect(buildSyndicateCard(library, inv, now, { mtime: midnight - 1 })).toMatchObject({
      target: null,
      scanStatus: "notAccepted",
      daily: { remaining: 16000 },
    });
  });
});

it("trusts daily pools from midnight UTC onward and resets stale or undated snapshots", () => {
  const inv = {
    PlayerLevel: 15,
    DailyAffiliation: 12400,
    DailyAffiliationCetus: 0,
    Affiliations: [{ Tag: ostrons.tag, Standing: 2500 }],
  };
  expect(alignedPoolStrip(null, now)).toBeNull();
  expect(alignedPoolStrip(inv, now, midnight)).toEqual({
    remaining: 12400,
    cap: 23500,
    spent: false,
  });
  expect(alignedPoolStrip({ ...inv, DailyAffiliation: 0 }, now, now)).toEqual({
    remaining: 0,
    cap: 23500,
    spent: true,
  });
  expect(buildSyndicateCard(ostrons, inv, now, fresh)).toMatchObject({
    level: 0,
    neutral: false,
    fraction: 0.5,
    daily: { remaining: 0, cap: 23500, spent: true },
  });
  for (const mtime of [midnight - 1, null, undefined]) {
    const reset = { remaining: 23500, cap: 23500, spent: false };
    expect(alignedPoolStrip(inv, now, mtime)).toEqual(reset);
    expect(buildSyndicateCard(ostrons, inv, now, { mtime: mtime ?? null }).daily).toEqual(reset);
  }
});
