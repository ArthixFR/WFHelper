import { beforeEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";

vi.mock("../../../src/lib/ipc.js", () => ({
  invoke: vi.fn(async () => null),
  on: vi.fn(() => () => {}),
  send: vi.fn(),
}));

import {
  normalizePlanSettings,
  patchRelicPlan,
  relicPlanSettings,
  relicPlanView,
  setPlanGoal,
  toggleExcludedRelic,
} from "../../../src/stores/relicPlan.js";

const goals = () => get(relicPlanSettings).goals;

describe("the saved relic plan", () => {
  beforeEach(() => patchRelicPlan(normalizePlanSettings(null)));

  it("falls back field by field on a damaged or foreign value", () => {
    const defaults = normalizePlanSettings(null);
    expect(normalizePlanSettings("text")).toEqual(defaults);
    expect(
      normalizePlanSettings({
        goals: [
          { root: "/Lotus/A", count: 40 },
          { root: "/Lotus/A", count: 2 },
          { root: 7 },
          null,
          { root: "/Lotus/B" },
        ],
        sort: "price",
        tier: "Requiem",
        fissure: "Omnia",
        squadSize: 7,
        excluded: ["Lith A1", 3, "Lith A1"],
        share: "yes",
      }),
    ).toEqual({
      ...defaults,
      goals: [
        { root: "/Lotus/A", count: 2 },
        { root: "/Lotus/B", count: 1 },
      ],
      fissure: "Omnia",
      excluded: ["Lith A1"],
    });
  });

  it("is not shared until the player says so", () => {
    expect(normalizePlanSettings({}).share).toBe(false);
  });

  it("adds a set last, changes it in place and takes it out at zero", () => {
    setPlanGoal("/Lotus/A", 1);
    setPlanGoal("/Lotus/B", 1);
    setPlanGoal("/Lotus/A", 3);
    expect(goals()).toEqual([
      { root: "/Lotus/A", count: 3 },
      { root: "/Lotus/B", count: 1 },
    ]);
    setPlanGoal("/Lotus/A", 0);
    expect(goals()).toEqual([{ root: "/Lotus/B", count: 1 }]);
  });

  it("keeps a relic out of the plan and puts it back", () => {
    toggleExcludedRelic("Lith A1");
    expect(get(relicPlanSettings).excluded).toEqual(["Lith A1"]);
    toggleExcludedRelic("Lith A1");
    expect(get(relicPlanSettings).excluded).toEqual([]);
  });

  it("has no view before the relic data came", () => {
    setPlanGoal("/Lotus/A", 1);
    expect(get(relicPlanView)).toBeNull();
  });
});
