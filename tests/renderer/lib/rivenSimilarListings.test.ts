import { describe, expect, it } from "vitest";

import {
  rankSimilarListings,
  rivenBuffUrlNames,
  rollCloseness,
  scoreRivenListing,
  type SimilarListingInput,
  type SimilarListingStat,
  type SimilarRivenSource,
} from "../../../config/shared/rivenSimilarListings";

// Rank-8 values, with rank 0 at a ninth of them as the game scales a riven.
function stat(tag: string, name: string, value: number, positive = true, multiplier = false) {
  const atRank = (rank: number) =>
    multiplier ? 1 + ((value - 1) * (rank + 1)) / 9 : (value * (rank + 1)) / 9;
  return {
    tag,
    name,
    positive,
    multiplier,
    displayValue: value,
    maxRankValue: value,
    rankValues: Array.from({ length: 9 }, (_, rank) => atRank(rank)),
  };
}

// Crit chance, crit damage and multishot, with a zoom curse.
const RIVEN: SimilarRivenSource = {
  maxRank: 8,
  stats: [
    stat("WeaponCritChanceMod", "Critical Chance", 150),
    stat("WeaponCritDamageMod", "Critical Damage", 120),
    stat("WeaponFireIterationsMod", "Multishot", 90),
    stat("WeaponZoomFovMod", "Zoom", -40, false),
  ],
};

const s = (urlName: string, value: number, positive = true): SimilarListingStat => ({
  name: urlName.replace(/_/g, " "),
  urlName,
  value,
  positive,
});

function listing(
  stats: SimilarListingStat[],
  extra: Partial<SimilarListingInput> = {},
): SimilarListingInput & { id: string } {
  return {
    id: extra.platinum != null ? `p${extra.platinum}` : "x",
    stats,
    modRank: 8,
    platinum: 100,
    buyoutPrice: null,
    startingPrice: null,
    ...extra,
  };
}

const SAME = [
  s("critical_chance", 150),
  s("critical_damage", 120),
  s("multishot", 90),
  s("zoom", -40, false),
];

describe("scoreRivenListing", () => {
  it("scores the same stats at the same rolls as an exact 100%", () => {
    for (const weight of ["presence", "moderate", "strong"] as const) {
      const match = scoreRivenListing(RIVEN, listing(SAME), weight);
      expect(match.exact).toBe(true);
      expect(match.pct).toBe(100);
      expect(match.matchedStats).toEqual(new Set([0, 1, 2, 3]));
    }
  });

  it("keeps the same stats exact when the rolls differ, and the roll weight sets the cost", () => {
    const weaker = listing([
      s("critical_chance", 120),
      s("critical_damage", 96),
      s("multishot", 72),
      s("zoom", -32, false),
    ]);

    const presence = scoreRivenListing(RIVEN, weaker, "presence");
    const moderate = scoreRivenListing(RIVEN, weaker, "moderate");
    const strong = scoreRivenListing(RIVEN, weaker, "strong");

    expect(presence).toMatchObject({ exact: true, pct: 100 });
    // 20% apart is half the tolerance: 0.6 + 0.4 * 0.5 and 0.3 + 0.7 * 0.5.
    expect(moderate).toMatchObject({ exact: true, pct: 80 });
    expect(strong).toMatchObject({ exact: true, pct: 65 });
  });

  it("gives a partial score to a listing sharing two of three buffs and the curse", () => {
    const match = scoreRivenListing(
      RIVEN,
      listing([
        s("critical_chance", 150),
        s("critical_damage", 120),
        s("toxin_damage", 90),
        s("zoom", -40, false),
      ]),
    );

    expect(match).toMatchObject({
      exact: false,
      pct: 73,
      buffsMatched: 2,
      buffsTotal: 3,
      curse: "same",
    });
    expect(match.matchedStats).toEqual(new Set([0, 1, 3]));
  });

  it("divides by the larger buff count, so a buff in excess costs as much as one missing", () => {
    const twoBuffRiven: SimilarRivenSource = { maxRank: 8, stats: RIVEN.stats.slice(0, 2) };
    const match = scoreRivenListing(
      twoBuffRiven,
      listing([s("critical_chance", 150), s("critical_damage", 120), s("multishot", 90)]),
      "presence",
    );

    // 2/3 of the buff weight, and a curse on neither side.
    expect(match).toMatchObject({ exact: false, pct: 73, curse: "none", buffsTotal: 3 });
  });

  it("never matches a buff against the same stat rolled as a curse", () => {
    const match = scoreRivenListing(
      RIVEN,
      listing([
        s("critical_damage", 120),
        s("multishot", 90),
        s("zoom", 30),
        s("critical_chance", -50, false),
      ]),
      "presence",
    );

    expect(match.buffsMatched).toBe(2);
    expect(match.curse).toBe("different");
    expect(match.matchedStats).toEqual(new Set([0, 1]));
    expect(match.pct).toBe(53);
  });

  it("keeps damage and critical damage apart", () => {
    const damageRiven: SimilarRivenSource = {
      maxRank: 8,
      stats: [stat("WeaponDamageAmountMod", "Damage", 150)],
    };
    const match = scoreRivenListing(damageRiven, listing([s("critical_damage", 150)]), "presence");

    expect(match.buffsMatched).toBe(0);
    expect(match.pct).toBe(20);
  });

  it("scores the curse: none on either side, one side only, a different one", () => {
    const buffsOnly: SimilarRivenSource = { maxRank: 8, stats: RIVEN.stats.slice(0, 3) };
    const threeBuffs = SAME.slice(0, 3);

    expect(scoreRivenListing(buffsOnly, listing(threeBuffs), "presence")).toMatchObject({
      curse: "none",
      pct: 100,
      exact: true,
    });
    expect(scoreRivenListing(RIVEN, listing(threeBuffs), "presence")).toMatchObject({
      curse: "oneSided",
      pct: 90,
      exact: false,
    });
    expect(
      scoreRivenListing(
        RIVEN,
        listing([...threeBuffs, s("impact_damage", -40, false)]),
        "presence",
      ),
    ).toMatchObject({ curse: "different", pct: 80, exact: false });
  });

  it("compares against the riven's value at the listing's rank", () => {
    const rankZero = listing(
      [
        s("critical_chance", 150 / 9),
        s("critical_damage", 120 / 9),
        s("multishot", 10),
        s("zoom", -40 / 9, false),
      ],
      { modRank: 0 },
    );

    expect(scoreRivenListing(RIVEN, rankZero, "strong").pct).toBe(100);
    expect(scoreRivenListing(RIVEN, { ...rankZero, modRank: 8 }, "strong").pct).toBe(30);
  });

  it("compares faction damage by its distance from x1", () => {
    const factionRiven: SimilarRivenSource = {
      maxRank: 8,
      stats: [stat("WeaponFactionDamageCorpus", "Damage to Corpus", 1.1, true, true)],
    };

    expect(
      scoreRivenListing(factionRiven, listing([s("damage_vs_corpus", 1.1)]), "strong").pct,
    ).toBe(100);
    // 0.05 against 0.10 from x1 is half the value, past the tolerance.
    expect(
      scoreRivenListing(factionRiven, listing([s("damage_vs_corpus", 1.05)]), "strong").pct,
    ).toBe(44);
  });

  it("falls back to the display name when a listing stat has no url_name", () => {
    const match = scoreRivenListing(
      RIVEN,
      listing([
        { name: "Critical Chance", value: 150, positive: true },
        { name: "Critical Damage", value: 120, positive: true },
        { name: "Multishot", value: 90, positive: true },
        { name: "Zoom", value: -40, positive: false },
      ]),
    );

    expect(match).toMatchObject({ exact: true, pct: 100 });
  });
});

describe("rankSimilarListings", () => {
  it("puts exact matches first, then the closest, then the cheapest", () => {
    const exactWeak = listing(
      [
        s("critical_chance", 90),
        s("critical_damage", 72),
        s("multishot", 54),
        s("zoom", -24, false),
      ],
      { platinum: 900 },
    );
    const partialCheap = listing(
      [s("critical_chance", 150), s("critical_damage", 120), s("toxin_damage", 90)],
      { platinum: 50 },
    );
    const partialBetter = listing(
      [s("critical_chance", 150), s("critical_damage", 120), s("heat_damage", 90), SAME[3]],
      { platinum: 300 },
    );
    const partialTie = listing(
      [s("critical_chance", 150), s("critical_damage", 120), s("cold_damage", 90), SAME[3]],
      { platinum: 200 },
    );

    const ranked = rankSimilarListings(
      RIVEN,
      [partialCheap, partialBetter, exactWeak, partialTie],
      { rollWeight: "strong", minPct: 30 },
    );

    expect(ranked.map((entry) => entry.listing.id)).toEqual(["p900", "p200", "p300", "p50"]);
    expect(ranked[0].match.pct).toBeLessThan(ranked[1].match.pct);
  });

  it("drops partial matches under the cutoff but never an exact one", () => {
    const exactWeak = listing(
      [
        s("critical_chance", 60),
        s("critical_damage", 48),
        s("multishot", 36),
        s("zoom", -16, false),
      ],
      { platinum: 1 },
    );
    const oneBuff = listing(
      [s("critical_chance", 150), s("toxin_damage", 90), s("heat_damage", 90)],
      {
        platinum: 2,
      },
    );

    const ranked = rankSimilarListings(RIVEN, [exactWeak, oneBuff], {
      rollWeight: "strong",
      minPct: 70,
    });

    expect(ranked.map((entry) => entry.listing.id)).toEqual(["p1"]);
    expect(ranked[0].match.pct).toBeLessThan(70);
    // One buff of three and a curse on one side only: 0.8 / 3 + 0.1.
    expect(scoreRivenListing(RIVEN, oneBuff).pct).toBe(37);
    expect(rankSimilarListings(RIVEN, [oneBuff], { minPct: 50 })).toHaveLength(0);
    expect(rankSimilarListings(RIVEN, [oneBuff], { minPct: 30 })).toHaveLength(1);
  });
});

describe("rollCloseness", () => {
  it("is 1 for equal rolls and reaches 0 at 40% apart", () => {
    expect(rollCloseness(100, 100)).toBe(1);
    expect(rollCloseness(0, 0)).toBe(1);
    expect(rollCloseness(100, 80)).toBeCloseTo(0.5);
    expect(rollCloseness(100, 60)).toBe(0);
    expect(rollCloseness(100, 10)).toBe(0);
  });
});

describe("rivenBuffUrlNames", () => {
  it("lists the WFM names of the buffs only, once each", () => {
    expect(rivenBuffUrlNames(RIVEN)).toEqual(["critical_chance", "critical_damage", "multishot"]);
    expect(
      rivenBuffUrlNames({
        maxRank: 8,
        stats: [
          stat("WeaponDamageAmountMod", "Damage", 100),
          stat("WeaponMeleeDamageMod", "Melee Damage", 100),
          stat("UnknownTag", "Mystery", 10),
        ],
      }),
    ).toEqual(["base_damage_/_melee_damage"]);
  });
});
