import { describe, expect, it } from "vitest";

import { rankSimilarForPanel, scannedBuffUrlNames } from "../../ipc/overlay/rivenSimilar";
import type { WfmRivenListing } from "../../services/wfmRivenSearch";

// A Boar card as the reroll screen reads it: crit chance, crit damage, multishot, -zoom.
const CARD = [
  { name: "Critical Chance", value: 150, positive: true },
  { name: "Critical Damage", value: 120, positive: true },
  { name: "Multishot", value: 110, positive: true },
  { name: "Zoom", value: -40, positive: false },
];

let nextId = 0;
function listing(
  stats: [urlName: string, value: number, positive?: boolean][],
  opts: Partial<WfmRivenListing> = {},
): WfmRivenListing {
  nextId++;
  return {
    id: `a${nextId}`,
    seller: "Fixture",
    sellerStatus: null,
    platinum: 100,
    stats: stats.map(([urlName, value, positive = true]) => ({
      name: urlName,
      urlName,
      value,
      positive,
    })),
    rerolls: 0,
    modRank: 8,
    startingPrice: null,
    buyoutPrice: 100,
    isDirectSell: true,
    ...opts,
  };
}

const OPTS = { rollWeight: "moderate" as const, minPct: 50, count: 30 };

describe("rankSimilarForPanel", () => {
  it("puts the same roll above a cheaper listing that only shares stat names loosely", () => {
    const same = listing(
      [
        ["critical_chance", 148],
        ["critical_damage", 118],
        ["multishot", 108],
        ["zoom", -38, false],
      ],
      { buyoutPrice: 900, platinum: 900 },
    );
    const other = listing([
      ["critical_chance", 60],
      ["damage_vs_grineer", 1.2],
      ["reload_speed", 40],
    ]);

    const ranked = rankSimilarForPanel(CARD, [other, same], OPTS);

    expect(ranked[0].id).toBe(same.id);
    expect(ranked[0].exactMatch).toBe(true);
    expect(ranked[0].matchedStats).toEqual([0, 1, 2, 3]);
    expect(ranked.some((entry) => entry.id === other.id)).toBe(false);
  });

  it("reads a lower-rank listing at its own rank", () => {
    const unranked = listing(
      [
        ["critical_chance", 150 / 9],
        ["critical_damage", 120 / 9],
        ["multishot", 110 / 9],
        ["zoom", -40 / 9, false],
      ],
      { modRank: 0 },
    );

    expect(rankSimilarForPanel(CARD, [unranked], OPTS)[0].matchPct).toBe(100);
  });

  it("keeps the closest direct sales behind bidding auctions", () => {
    const close = [
      ["critical_chance", 150],
      ["critical_damage", 120],
      ["multishot", 110],
      ["zoom", -40, false],
    ] as [string, number, boolean?][];
    const auctions = Array.from({ length: 3 }, () =>
      listing(close, { isDirectSell: false, buyoutPrice: null, startingPrice: 50 }),
    );
    const direct = Array.from({ length: 3 }, () => listing(close));

    const pool = rankSimilarForPanel(CARD, [...auctions, ...direct], { ...OPTS, count: 2 });

    expect(pool.filter((entry) => entry.isDirectSell)).toHaveLength(2);
    expect(pool.length).toBeGreaterThanOrEqual(2);
  });

  it("names the card's buffs for the narrowed search", () => {
    expect(scannedBuffUrlNames(CARD).sort()).toEqual([
      "critical_chance",
      "critical_damage",
      "multishot",
    ]);
  });
});
