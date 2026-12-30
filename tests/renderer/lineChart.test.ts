import { describe, expect, it } from "vitest";

import { indexTicks, monoWidth, timeTicks, valueTicks } from "../../src/lib/lineChart.js";

const labels = (ticks: { label: string }[]) => ticks.map((tick) => tick.label);

describe("line chart ticks", () => {
  it("names every number of a short series and thins out a long one", () => {
    const series = (length: number) => Array.from({ length }, (_, i) => i + 1);
    expect(labels(indexTicks(series(6)))).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(labels(indexTicks(series(14)))).toEqual(["1", "2", "4", "6", "8", "10", "12", "14"]);
    expect(indexTicks([7, 8])).toEqual([
      { x: 1, label: "7" },
      { x: 2, label: "8" },
    ]);
    // The Circuit starts its waves over with each defense.
    expect(indexTicks([1, 2, 1, 2])).toEqual([
      { x: 1, label: "1" },
      { x: 2, label: "2" },
      { x: 3, label: "1" },
      { x: 4, label: "2" },
    ]);
  });

  it("puts times on round steps inside the span", () => {
    const seconds = (from: number, to: number) => timeTicks(from, to, String).map((t) => t.x);
    expect(seconds(0, 84)).toEqual([0, 15, 30, 45, 60, 75]);
    expect(seconds(567.6, 800.1)).toEqual([600, 660, 720, 780]);
    expect(seconds(0, 5_302)).toEqual([0, 900, 1_800, 2_700, 3_600, 4_500]);
  });

  it("measures a text in ems, CJK signs being wider", () => {
    expect(monoWidth("Zone 3")).toBeCloseTo(3.6);
    expect(monoWidth("区域 3")).toBeCloseTo(3.2);
  });

  it("steps values by 1, 2 or 5 and copes with a flat series", () => {
    expect(valueTicks(9, 21)).toEqual([9, 11, 13, 15, 17, 19, 21]);
    expect(valueTicks(0, 300)).toEqual([0, 50, 100, 150, 200, 250, 300]);
    expect(valueTicks(5, 5)).toEqual([5]);
  });
});
