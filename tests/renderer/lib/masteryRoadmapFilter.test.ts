import { describe, expect, it } from "vitest";

import type { MasteryRoadmap, RoadmapSource } from "../../../src/lib/masteryRoadmap.js";
import type { MasteryRoadmapRecommendation } from "../../../src/lib/masteryRoadmap.js";
import {
  buildRoadmapView,
  emptyRoadmapFilter,
  normalizeRoadmapFilter,
  sortRoadmapEntries,
  toggled,
  type RoadmapFilter,
  type RoadmapView,
} from "../../../src/lib/masteryRoadmapFilter.js";

function rec(
  name: string,
  access: MasteryRoadmapRecommendation["access"],
  over: Partial<MasteryRoadmapRecommendation> = {},
): MasteryRoadmapRecommendation {
  return {
    name,
    uniqueName: `/${name}`,
    internalName: `/${name}`,
    category: "Primary",
    isPrime: name.endsWith("Prime"),
    masteryXpRemaining: 3_000,
    estimatedCost: null,
    relicProbability: null,
    access,
    ...over,
  } as MasteryRoadmapRecommendation;
}

const roadmap: MasteryRoadmap = {
  easy: [rec("Soma", "owned", { masteryXpRemaining: 1_800 }), rec("Kuva Bramma", "owned")],
  relics: [
    rec("Paris Prime", "relics", { relicProbability: 1 }),
    rec("Mesa Prime", "relics", {
      relicProbability: 0.5,
      category: "Warframes",
      masteryXpRemaining: 6_000,
    }),
    rec("Nikana Prime", "relics", { relicProbability: 0.08, category: "Melee" }),
  ],
  platinum: [
    rec("Nikana Prime", "platinum", { estimatedCost: 30, category: "Melee" }),
    rec("Mesa Prime", "platinum", {
      estimatedCost: 60,
      category: "Warframes",
      masteryXpRemaining: 6_000,
    }),
    rec("Prisma Gorgon", "platinum", { estimatedCost: 20 }),
  ],
  hunt: [rec("Tenet Livia", "hunt", { category: "Melee", masteryXpRemaining: 4_000 })],
};

function view(
  filter: Partial<RoadmapFilter> = {},
  over: { search?: string; relicsFirst?: boolean; minRelicChance?: number } = {},
): RoadmapView {
  return buildRoadmapView(roadmap, {
    filter: { ...emptyRoadmapFilter(), ...filter },
    search: "",
    relicsFirst: true,
    minRelicChance: 0.5,
    ...over,
  });
}

const shown = ({ entries }: RoadmapView): Array<[RoadmapSource, string]> =>
  entries.map((entry) => [entry.source, entry.item.name]);

describe("buildRoadmapView", () => {
  it("shows every item once, in recommended order, when nothing is picked", () => {
    expect(shown(view())).toEqual([
      ["easy", "Soma"],
      ["easy", "Kuva Bramma"],
      ["relics", "Paris Prime"],
      ["relics", "Mesa Prime"],
      ["platinum", "Nikana Prime"],
      ["platinum", "Prisma Gorgon"],
      ["hunt", "Tenet Livia"],
    ]);
  });

  it("adds up choices within a group and narrows across groups", () => {
    expect(shown(view({ families: ["prime", "lich"], categories: ["Melee"] }))).toEqual([
      ["platinum", "Nikana Prime"],
      ["hunt", "Tenet Livia"],
    ]);
  });

  it("keeps the other way to get the item on its card", () => {
    const entries = view().entries;
    const other = (name: string) =>
      entries.find((entry) => entry.item.name === name)?.other?.access ?? null;
    expect(other("Mesa Prime")).toBe("platinum");
    expect(other("Nikana Prime")).toBe("relics");
    expect(other("Paris Prime")).toBeNull();
  });

  it("moves an item between relics and platinum with the chance asked for", () => {
    expect(view().twoWay).toEqual({ total: 2, relics: 1 });
    expect(view({ sources: ["platinum"] }).entries.map((entry) => entry.item.name)).toEqual([
      "Nikana Prime",
      "Prisma Gorgon",
    ]);
    const lenient = view({ sources: ["platinum"] }, { minRelicChance: 0.05 });
    expect(shown(lenient)).toEqual([["platinum", "Prisma Gorgon"]]);
    expect(lenient.twoWay).toEqual({ total: 2, relics: 2 });
  });

  it("lists an item under both sources without the priority, and counts its XP once", () => {
    const both = view({}, { relicsFirst: false });
    expect(both.counts.sources).toEqual({ easy: 2, relics: 3, platinum: 3, hunt: 1 });
    expect(both.gains).toEqual([
      { source: "easy", count: 2, xp: 4_800 },
      { source: "relics", count: 3, xp: 12_000 },
      { source: "platinum", count: 1, xp: 3_000 },
      { source: "hunt", count: 1, xp: 4_000 },
    ]);
    expect(shown(view({ sources: ["platinum"] }, { relicsFirst: false }))).toEqual([
      ["platinum", "Nikana Prime"],
      ["platinum", "Mesa Prime"],
      ["platinum", "Prisma Gorgon"],
    ]);
  });

  it("counts each option against the other groups, not its own", () => {
    const { counts } = view({ sources: ["relics"], families: ["lich"] });
    expect(counts.sources).toEqual({ easy: 1, relics: 0, platinum: 0, hunt: 1 });
    expect(counts.families).toEqual({ prime: 2, lich: 0, other: 0 });
    expect(counts.categories).toEqual({ Primary: 0, Warframes: 0, Melee: 0 });
  });

  it("projects only what is shown", () => {
    expect(view({ families: ["lich"] }).gains).toEqual([
      { source: "easy", count: 1, xp: 3_000 },
      { source: "hunt", count: 1, xp: 4_000 },
    ]);
    expect(view({}, { search: "zzz" }).gains).toEqual([]);
  });

  it("searches the English and the localized name", () => {
    const localized = buildRoadmapView(
      { ...roadmap, easy: [rec("Soma", "owned", { displayName: "소마" })] },
      { filter: emptyRoadmapFilter(), search: "소마", relicsFirst: true, minRelicChance: 0.5 },
    );
    expect(shown(localized)).toEqual([["easy", "Soma"]]);
    expect(shown(view({}, { search: " soma " }))).toEqual([["easy", "Soma"]]);
  });

  it("keeps a picked category listed after its last item is gone", () => {
    expect(view({ categories: ["Amps"] }).counts.categories).toHaveProperty("Amps", 0);
  });
});

describe("sortRoadmapEntries", () => {
  it("puts what is not for sale after every price", () => {
    const names = sortRoadmapEntries(view().entries, "price").map((entry) => entry.item.name);
    expect(names.slice(0, 3)).toEqual(["Prisma Gorgon", "Nikana Prime", "Soma"]);
  });

  it("sorts by XP and keeps the recommended order on ties", () => {
    const names = sortRoadmapEntries(view().entries, "xp").map((entry) => entry.item.name);
    expect(names).toEqual([
      "Mesa Prime",
      "Tenet Livia",
      "Kuva Bramma",
      "Paris Prime",
      "Nikana Prime",
      "Prisma Gorgon",
      "Soma",
    ]);
  });
});

describe("normalizeRoadmapFilter", () => {
  it("drops what the roadmap does not offer", () => {
    expect(
      normalizeRoadmapFilter({
        sources: ["hunt", "gone", "easy"],
        families: "prime",
        categories: ["Melee", 4, "Melee"],
      }),
    ).toEqual({ sources: ["easy", "hunt"], families: [], categories: ["Melee"] });
    expect(normalizeRoadmapFilter(null)).toEqual(emptyRoadmapFilter());
  });
});

describe("toggled", () => {
  it("adds and removes one choice", () => {
    expect(toggled(["a"], "b")).toEqual(["a", "b"]);
    expect(toggled(["a", "b"], "a")).toEqual(["b"]);
  });
});
