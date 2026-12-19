import { describe, expect, it } from "vitest";

import { heldStats, type CardStat } from "../../config/shared/rivenLocks";

const stat = (name: string, value: number, positive = true): CardStat => ({
  name,
  value,
  positive,
});

describe("heldStats", () => {
  // Two Soma cards from the trait-locked fixtures: 38 then 39 rolls.
  const before = [stat("Damage to Grineer", 1.5), stat("Critical Chance", 167.2)];

  it("finds the stat a lock carried over at its exact value", () => {
    const after = [stat("Puncture", 133.7), stat("Critical Chance", 167.2)];
    expect(heldStats(before, after)).toEqual(["Critical Chance"]);
  });

  it("ignores a stat that rolled again to another value", () => {
    const after = [stat("Puncture", 133.7), stat("Critical Chance", 160.4)];
    expect(heldStats(before, after)).toEqual([]);
  });

  it("does not match a curse against a buff of the same name", () => {
    const after = [stat("Puncture", 133.7), stat("Critical Chance", 167.2, false)];
    expect(heldStats(before, after)).toEqual([]);
  });

  it("treats a card kept whole as the old card read twice", () => {
    expect(heldStats(before, before)).toEqual([]);
    const three = [stat("A", 1), stat("B", 2), stat("C", 3), stat("D", 4)];
    expect(heldStats(three, [stat("A", 1), stat("B", 2), stat("C", 3), stat("E", 5)])).toEqual([]);
  });
});
