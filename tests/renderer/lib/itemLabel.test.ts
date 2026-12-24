import { describe, expect, it } from "vitest";

import { compareItemLabels, englishNameBehind, itemLabel } from "../../../src/lib/itemLabel";

describe("itemLabel", () => {
  it("prefers the localized name and falls back to English", () => {
    expect(itemLabel({ name: "Serration", displayName: "Einkerbung" })).toBe("Einkerbung");
    expect(itemLabel({ name: "Serration" })).toBe("Serration");
  });

  it("never renders undefined at a caller that has no item yet", () => {
    expect(itemLabel(null)).toBe("");
    expect(itemLabel(undefined)).toBe("");
    expect(itemLabel({})).toBe("");
    expect(itemLabel({ name: "", displayName: "" })).toBe("");
  });
});

describe("englishNameBehind", () => {
  it("names the English item only when the label is not already it", () => {
    expect(englishNameBehind({ name: "Serration", displayName: "Einkerbung" })).toBe("Serration");
    expect(englishNameBehind({ name: "Serration", displayName: "Serration" })).toBe("");
    expect(englishNameBehind({ name: "Serration" })).toBe("");
    expect(englishNameBehind(null)).toBe("");
  });
});

describe("compareItemLabels", () => {
  it("orders by the localized label the list shows, not the English name", () => {
    const rows = [
      { name: "Serration", displayName: "Einkerbung" },
      { name: "Hornet Strike", displayName: "Hornissenstich" },
      { name: "Vitality" },
    ];

    expect([...rows].sort(compareItemLabels).map(itemLabel)).toEqual([
      "Einkerbung",
      "Hornissenstich",
      "Vitality",
    ]);
  });
});
