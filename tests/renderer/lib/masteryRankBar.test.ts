import { describe, expect, it } from "vitest";

import {
  buildRankBar,
  placeRankMarks,
  roadmapCategoryXp,
  type CrossedRank,
  type RankSource,
} from "../../../src/lib/masteryRankBar.js";
import type { MasteryRoadmapRecommendation } from "../../../src/lib/masteryRoadmap.js";

const WIDTHS: Record<RankSource, number> = { banked: 150, easy: 100, relics: 110, platinum: 120 };

function crossedAt(position: number, source: RankSource, rank: number): CrossedRank {
  return { rank, source, position, thresholdXp: rank * rank * 2_500 };
}

function item(uniqueName: string, masteryXpRemaining: number): MasteryRoadmapRecommendation {
  return {
    uniqueName,
    internalName: uniqueName,
    masteryXpRemaining,
  } as MasteryRoadmapRecommendation;
}

describe("buildRankBar", () => {
  it("runs from the current rank to the next one without any gain", () => {
    const bar = buildRankBar(16, 698_400, []);
    expect(bar).toMatchObject({ reachedRank: 16, bankedRank: 16, gainedXp: 0, xpToNext: 24_100 });
    expect(bar?.crossed).toEqual([]);
    expect(bar?.segments).toHaveLength(1);
    expect(bar?.segments[0].width).toBeCloseTo((58_400 / 82_500) * 100);
  });

  it("credits each crossed rank to the category that reaches it", () => {
    const bar = buildRankBar(16, 698_400, [
      { category: "easy", xp: 51_000 },
      { category: "relics", xp: 72_000 },
      { category: "platinum", xp: 264_000 },
    ]);
    expect(bar).toMatchObject({ reachedRank: 20, gainedXp: 387_000, xpToNext: 17_100 });
    expect(bar?.crossed.map(({ rank, source }) => [rank, source])).toEqual([
      [17, "easy"],
      [18, "relics"],
      [19, "platinum"],
      [20, "platinum"],
    ]);
    const segments = bar?.segments ?? [];
    for (let index = 1; index < segments.length; index++) {
      const previous = segments[index - 1];
      expect(segments[index].start).toBeCloseTo(previous.start + previous.width);
    }
    const last = segments[segments.length - 1];
    expect(last.start + last.width).toBeLessThan(100);
  });

  // Issue 23: an MR 28 account with 40,600 easy XP was told it could reach MR 28.
  it("crosses nothing when the gain stays inside the rank", () => {
    const bar = buildRankBar(28, 2_000_000, [{ category: "easy", xp: 40_600 }]);
    expect(bar?.reachedRank).toBe(28);
    expect(bar?.crossed).toEqual([]);
  });

  // Discord (Silber): MR 6 with 184,968 XP and an empty Foundry showed nothing.
  it("marks ranks the banked XP already covers as banked", () => {
    const bar = buildRankBar(6, 184_968, [{ category: "easy", xp: 20_000 }]);
    expect(bar).toMatchObject({ bankedRank: 8, reachedRank: 9 });
    expect(bar?.crossed.map(({ rank, source }) => [rank, source])).toEqual([
      [7, "banked"],
      [8, "banked"],
      [9, "easy"],
    ]);
  });

  it("counts a rank reached exactly on its threshold", () => {
    expect(buildRankBar(16, 722_500, [])?.crossed).toMatchObject([{ rank: 17, source: "banked" }]);
    expect(buildRankBar(16, 700_000, [{ category: "easy", xp: 22_500 }])?.crossed).toMatchObject([
      { rank: 17, source: "easy" },
    ]);
  });

  it("follows the flat legendary steps", () => {
    const bar = buildRankBar(31, 2_400_000, [{ category: "easy", xp: 150_000 }]);
    expect(bar).toMatchObject({ reachedRank: 32, xpToNext: 142_500 });
  });

  it("skips empty gains", () => {
    expect(buildRankBar(16, 698_400, [{ category: "relics", xp: 0 }])?.segments).toHaveLength(1);
  });

  it("has nothing to place without a rank or with a total below it", () => {
    expect(buildRankBar(null, 698_400, [])).toBeNull();
    expect(buildRankBar(16, null, [])).toBeNull();
    expect(buildRankBar(16, 600_000, [])).toBeNull();
  });
});

describe("placeRankMarks", () => {
  it("labels every crossed rank while they fit", () => {
    const marks = placeRankMarks(
      [crossedAt(20, "easy", 17), crossedAt(45, "relics", 18), crossedAt(75, "relics", 19)],
      1_000,
      WIDTHS,
    );
    expect(marks.map((mark) => mark.rank)).toEqual([17, 18, 19]);
    expect(marks.map((mark) => mark.center)).toEqual([200, 450, 750]);
  });

  it("falls back to the highest rank of each category", () => {
    const marks = placeRankMarks(
      [
        crossedAt(10, "easy", 6),
        crossedAt(15, "easy", 7),
        crossedAt(30, "relics", 8),
        crossedAt(35, "relics", 9),
        crossedAt(80, "platinum", 10),
      ],
      1_000,
      WIDTHS,
    );
    expect(marks.map((mark) => mark.rank)).toEqual([7, 9, 10]);
  });

  it("drops the lower rank when two categories still collide", () => {
    const marks = placeRankMarks(
      [crossedAt(50, "easy", 17), crossedAt(55, "relics", 18)],
      1_000,
      WIDTHS,
    );
    expect(marks.map((mark) => mark.rank)).toEqual([18]);
  });

  it("shares one label between the banked ranks", () => {
    const marks = placeRankMarks(
      [crossedAt(20, "banked", 13), crossedAt(50, "banked", 14), crossedAt(80, "easy", 15)],
      1_000,
      WIDTHS,
    );
    expect(marks.map((mark) => mark.rank)).toEqual([14, 15]);
  });

  it("keeps a label inside the bar and its tip on the rank", () => {
    const [mark] = placeRankMarks([crossedAt(1, "easy", 6)], 1_000, WIDTHS);
    expect(mark.center).toBe(50);
    expect(mark.tipOffset).toBe(-40);
  });

  it("waits for the measured widths", () => {
    expect(placeRankMarks([crossedAt(50, "easy", 17)], 0, WIDTHS)).toEqual([]);
    expect(placeRankMarks([crossedAt(50, "easy", 17)], 1_000, {})).toEqual([]);
  });
});

describe("roadmapCategoryXp", () => {
  it("reports the XP an item brings to both relics and platinum", () => {
    expect(
      roadmapCategoryXp({
        easy: [item("/A", 3_000)],
        relics: [item("/B", 6_000), item("/C", 3_000)],
        platinum: [item("/B", 6_000), item("/D", 1_500)],
      }),
    ).toEqual({ easy: 3_000, relics: 9_000, platinum: 7_500, relicsAndPlatinum: 6_000 });
  });
});
