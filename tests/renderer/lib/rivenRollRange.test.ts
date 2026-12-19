import { describe, expect, it } from "vitest";

import { rollRange } from "../../../renderer/riven-roll-range.js";

describe("rollRange", () => {
  it("spans 0.9 to 1.1 of the base around a mid roll", () => {
    const range = rollRange({ value: 150, rollFloat: 0.5, positive: true });
    expect(range?.weak).toBeCloseTo(135, 6);
    expect(range?.strong).toBeCloseTo(165, 6);
  });

  it("finds the same range from a top roll", () => {
    const range = rollRange({ value: 165, rollFloat: 1, positive: true });
    expect(range?.weak).toBeCloseTo(135, 6);
    expect(range?.strong).toBeCloseTo(165, 6);
  });

  it("scales only the part of a multiplier past x1", () => {
    const buff = rollRange({ value: 1.32, rollFloat: 0.5, multiplier: true, positive: true });
    expect(buff?.weak).toBeCloseTo(1.288, 6);
    expect(buff?.strong).toBeCloseTo(1.352, 6);
    expect(buff?.decimals).toBe(2);
    // A faction curse's harshest roll is its lowest multiplier.
    const curse = rollRange({ value: 0.82, rollFloat: 0.5, multiplier: true, positive: false });
    expect(curse?.strong).toBeCloseTo(0.802, 6);
    expect(curse?.weak).toBeCloseTo(0.838, 6);
  });

  it("gives nothing without a value or a roll", () => {
    expect(rollRange({ value: null, rollFloat: 0.5 })).toBeNull();
    expect(rollRange({ value: 120, rollFloat: undefined })).toBeNull();
  });
});
