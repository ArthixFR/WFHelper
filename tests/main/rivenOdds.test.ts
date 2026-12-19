import { describe, expect, it } from "vitest";

import {
  attemptsFor,
  choose,
  evaluatePlan,
  gradeChance,
  nextGoal,
  rollProgress,
  type PlannerTrait,
  type PlannerWeapon,
  type PoolState,
  type RivenPlan,
} from "../../config/shared/rivenOdds";
import { sanitizePlannerState } from "../../config/shared/rivenPlanState";

function trait(
  tag: string,
  positive: PoolState,
  negative: PoolState,
  vintage = false,
): PlannerTrait {
  return { tag, name: tag, positive, negative, vintage };
}

function weapon(traits: PlannerTrait[], splices: PlannerWeapon["splices"] = []): PlannerWeapon {
  return { name: "Test", rivenType: "Rifle", traits, splices };
}

function plan(overrides: Partial<RivenPlan>): RivenPlan {
  return {
    layout: "2p0n",
    positives: [[], []],
    negatives: [],
    spliceGrade: null,
    lock: null,
    cycles: 9,
    hasLayout: false,
    ...overrides,
  };
}

const TEN = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];

describe("riven odds basics", () => {
  it("counts combinations and grade chances", () => {
    expect(choose(10, 2)).toBe(45);
    expect(choose(4, 5)).toBe(0);
    expect(gradeChance("S")).toBeCloseTo(0.025);
    expect(gradeChance("A")).toBeCloseTo(0.225);
    expect(gradeChance(null)).toBe(1);
    expect(attemptsFor(0.5, 0.5)).toBe(1);
    expect(attemptsFor(0.1, 0.9)).toBe(22);
  });
});

describe("evaluatePlan", () => {
  it("prices a free cycle at one layout in four times one pair in C(p, 2)", () => {
    const w = weapon(TEN.map((t) => trait(t, "allowed", "excluded")));
    const result = evaluatePlan(w, plan({ positives: [["a"], ["b"]] }));
    expect(result.ok).toBe(true);
    expect(result.finalChance.min).toBeCloseTo(0.25 / 45, 10);
    expect(result.rolls.min).toBeCloseTo(180, 6);
    // Past nine cycles every cycle costs the capped 3500.
    expect(result.kuva.min).toBeCloseTo(180 * 3500, 3);
  });

  it("splits the negative evenly over the curses the positives leave", () => {
    const w = weapon(TEN.map((t) => trait(t, "allowed", "allowed")));
    const result = evaluatePlan(
      w,
      plan({ layout: "2p1n", positives: [["a"], ["b"]], negatives: ["c"] }),
    );
    expect(result.finalChance.min).toBeCloseTo((0.25 / 45) * (1 / 8), 12);
  });

  it("ramps the Kuva price over the first cycles", () => {
    const w = weapon(["a", "b"].map((t) => trait(t, "allowed", "excluded")));
    // Only one pair exists, so the 2p0n layout is the whole chance.
    const result = evaluatePlan(w, plan({ positives: [["a"], ["b"]], cycles: 0 }));
    expect(result.rolls.min).toBeCloseTo(4, 6);
    const p = 0.25;
    const ramp = [900, 1000, 1200, 1400, 1700, 2000, 2350, 2750, 3150, 3500];
    let expected = 0;
    for (let i = 0; i < ramp.length; i++) expected += (1 - p) ** i * ramp[i];
    expected += ((1 - p) ** ramp.length / p) * 3500;
    expect(result.kuva.min).toBeCloseTo(expected, 3);
  });

  it("locks the target trait after holding the negative for its layout", () => {
    const w = weapon(["a", "b", "c", "d", "e"].map((t) => trait(t, "allowed", "allowed")));
    const result = evaluatePlan(
      w,
      plan({ layout: "2p1n", positives: [["a"], []], lock: { slot: 0, grade: null } }),
    );
    expect(result.ok).toBe(true);
    const kinds = result.stages.map((s) => `${s.kind}:${s.route}`);
    // Free: 10 cycles at 3500. Holding a negative: 4 to find the layout, then
    // 2 locked cycles (a in two draws from four), 28000 in all.
    expect(kinds).toEqual(["layout:free", "lock:holdNegative", "final:holdPositive"]);
    expect(result.rolls.min).toBeCloseTo(6, 6);
    expect(result.kuva.min).toBeCloseTo(28000, 3);
  });

  it("splices by finding one ingredient, then locking it for its partner", () => {
    const w = weapon(
      ["x", "y", "z", "w"].map((t) => trait(t, "allowed", "excluded")),
      [{ tag: "S", name: "Spliced", recipes: [["x", "y"]] }],
    );
    const result = evaluatePlan(w, plan({ positives: [["S"], []] }));
    expect(result.ok).toBe(true);
    const splice = result.stages.find((s) => s.kind === "splice");
    expect(splice?.route).toBe("ingredientFree");
    // 24/5 free cycles to see x or y, then 4/5 of the time 3 locked ones for the partner.
    expect(result.rolls.min).toBeCloseTo(7.2, 6);
    expect(result.kuva.min).toBeCloseTo(4.8 * 3500 + 2.4 * 7000, 3);
  });

  it("spans unresolved pool entries", () => {
    const traits = TEN.map((t) => trait(t, "allowed", "excluded"));
    traits.push(trait("k", "unresolved", "excluded"));
    const result = evaluatePlan(weapon(traits), plan({ positives: [["a"], ["b"]] }));
    expect(result.uncertain).toBe(true);
    expect(result.finalChance.max).toBeCloseTo(0.25 / 45, 10);
    expect(result.finalChance.min).toBeCloseTo(0.25 / 55, 10);
  });

  it("refuses a vintage trait that is not the lock", () => {
    const traits = TEN.map((t) => trait(t, "allowed", "excluded"));
    traits.push(trait("old", "excluded", "excluded", true));
    const w = weapon(traits);
    expect(evaluatePlan(w, plan({ positives: [["old"], ["a"]] })).problem).toBe("vintageNeedsLock");
    const held = evaluatePlan(
      w,
      plan({ positives: [["old"], ["a"]], lock: { slot: 0, grade: null } }),
    );
    expect(held.ok).toBe(true);
    // The vintage trait stays; each locked cycle draws a from the other ten.
    expect(held.stages.map((s) => s.kind)).toEqual(["final"]);
    expect(held.finalChance.min).toBeCloseTo(1 / 10, 10);
  });

  it("reports a lock on a slot with several choices", () => {
    const w = weapon(TEN.map((t) => trait(t, "allowed", "excluded")));
    expect(
      evaluatePlan(w, plan({ positives: [["a", "b"], []], lock: { slot: 0, grade: null } }))
        .problem,
    ).toBe("lockNotSingle");
  });
});

describe("rollProgress", () => {
  const w = weapon(
    TEN.map((t) => trait(t, "allowed", "allowed")),
    [{ tag: "S", name: "Spliced", recipes: [["a", "b"]] }],
  );

  it("matches a card in any slot order", () => {
    const p = plan({ layout: "2p1n", positives: [["a"], ["b", "c"]], negatives: ["d"] });
    const hit = rollProgress(w, p, {
      positives: [
        { tag: "c", grade: "B" },
        { tag: "a", grade: "A" },
      ],
      negative: { tag: "d", grade: "C" },
    });
    expect(hit.target).toBe(true);
    const wrongNegative = rollProgress(w, p, {
      positives: [
        { tag: "c", grade: "B" },
        { tag: "a", grade: "A" },
      ],
      negative: { tag: "e", grade: "C" },
    });
    expect(wrongNegative.target).toBe(false);
  });

  it("flags a lock candidate only at its grade", () => {
    const p = plan({ positives: [["a"], []], lock: { slot: 0, grade: "A" } });
    const low = rollProgress(w, p, {
      positives: [
        { tag: "a", grade: "B" },
        { tag: "c", grade: "B" },
      ],
      negative: null,
    });
    expect(low.lockReady).toBe(false);
    const good = rollProgress(w, p, {
      positives: [
        { tag: "a", grade: "A+" },
        { tag: "c", grade: "B" },
      ],
      negative: null,
    });
    expect(good.lockReady).toBe(true);
  });

  it("sees a splice pair split across a positive and the negative", () => {
    const p = plan({ layout: "2p1n", positives: [["S"], []], spliceGrade: "A" });
    const card = (negativeGrade: string) => ({
      positives: [
        { tag: "a", grade: "C" },
        { tag: "c", grade: "B" },
      ],
      negative: { tag: "b", grade: negativeGrade },
    });
    // A harsh curse grades low but rolled high, and the splice keeps that roll.
    expect(rollProgress(w, p, card("C-")).spliceReady).toBe(true);
    expect(rollProgress(w, p, card("S")).spliceReady).toBe(false);
  });
});

describe("roll status for the overlay", () => {
  const w = weapon(TEN.map((t) => trait(t, "allowed", "allowed")));
  const p = plan({
    layout: "3p1n",
    positives: [["a"], ["b"], ["c"]],
    negatives: ["d"],
    lock: { slot: 0, grade: "A" },
  });
  const result = evaluatePlan(w, p);
  const card = (positives: Array<[string, string]>, negative: string | null) => ({
    positives: positives.map(([tag, grade]) => ({ tag, grade })),
    negative: negative ? { tag: negative, grade: "B" } : null,
  });

  it("counts the target stats a card holds and checks its layout", () => {
    const roll = card(
      [
        ["b", "B"],
        ["e", "B"],
        ["a", "C"],
      ],
      "d",
    );
    const progress = rollProgress(w, p, roll);
    expect(progress).toMatchObject({ layoutOk: true, matched: 3, slots: 4, target: false });
    const short = rollProgress(
      w,
      p,
      card(
        [
          ["b", "B"],
          ["e", "B"],
        ],
        null,
      ),
    );
    expect(short).toMatchObject({ layoutOk: false, matched: 1, slots: 4 });
  });

  it("points at the layout, then the lock, then the whole target", () => {
    const goalOf = (roll: ReturnType<typeof card>, held = false) => {
      const goal = nextGoal(w, p, result, roll, rollProgress(w, p, roll), held);
      return goal && `${goal.stage.kind}${goal.then ? " then" : ""}`;
    };
    expect(
      goalOf(
        card(
          [
            ["a", "S"],
            ["e", "B"],
          ],
          null,
        ),
      ),
    ).toBe("layout");
    // Right layout, but the lock's stat is missing or below its grade.
    expect(
      goalOf(
        card(
          [
            ["b", "B"],
            ["e", "B"],
            ["f", "B"],
          ],
          "d",
        ),
      ),
    ).toBe("lock");
    expect(
      goalOf(
        card(
          [
            ["a", "C"],
            ["e", "B"],
            ["f", "B"],
          ],
          "d",
        ),
      ),
    ).toBe("lock");
    // Lock it, then hunt the rest; once it is held every card carries it.
    expect(
      goalOf(
        card(
          [
            ["a", "A+"],
            ["e", "B"],
            ["f", "B"],
          ],
          "d",
        ),
      ),
    ).toBe("final then");
    expect(
      goalOf(
        card(
          [
            ["a", "A+"],
            ["e", "B"],
            ["f", "B"],
          ],
          "d",
        ),
        true,
      ),
    ).toBe("final");
  });

  it("names the stats that fill the target and the lock's trait", () => {
    const progress = rollProgress(
      w,
      p,
      card(
        [
          ["b", "B"],
          ["e", "B"],
          ["a", "C"],
        ],
        "d",
      ),
    );
    expect([...progress.matchedTags].sort()).toEqual(["a", "b", "d"]);
    expect(progress.lockTag).toBe("a");
    expect(progress.spliceTags).toBeNull();
  });
});

describe("planner state", () => {
  it("follows the plan by default and keeps a saved choice", () => {
    expect(sanitizePlannerState({}).follow).toBe(true);
    expect(sanitizePlannerState({ follow: false }).follow).toBe(false);
  });
});
