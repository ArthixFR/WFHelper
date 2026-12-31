import { describe, expect, it } from "vitest";

import {
  canonicalRivenStatName,
  formatRivenListingStatValue,
  rivenStatUnit,
} from "../../../renderer/riven-similarity.js";

describe("rivenStatUnit", () => {
  it("gives raw stats their in-game unit and other stats a percent", () => {
    expect(rivenStatUnit("Range")).toBe("");
    expect(rivenStatUnit("Punch Through")).toBe("");
    expect(rivenStatUnit("Initial Combo")).toBe("");
    expect(rivenStatUnit("channeling_damage")).toBe("");
    expect(rivenStatUnit("Combo Duration")).toBe("s");
    expect(rivenStatUnit("Critical Chance")).toBe("%");
    expect(rivenStatUnit(null)).toBe("%");
  });
});

describe("canonicalRivenStatName", () => {
  it("merges names that share one underlying attribute", () => {
    expect(canonicalRivenStatName("Attack Speed")).toBe("fire rate");
    expect(canonicalRivenStatName("Fire Rate")).toBe("fire rate");
    expect(canonicalRivenStatName("Melee Damage")).toBe("damage");
    expect(canonicalRivenStatName("Critical Chance for Slide Attack")).toBe("slide attack");
    expect(canonicalRivenStatName("Recoil")).toBe("weapon recoil");
    expect(canonicalRivenStatName("Heavy Attack")).toBe("heavy attack efficiency");
  });

  it("keeps distinct stats distinct - no substring merging", () => {
    expect(canonicalRivenStatName("Critical Damage")).toBe("critical damage");
    expect(canonicalRivenStatName("Damage")).toBe("damage");
    expect(canonicalRivenStatName("Critical Damage")).not.toBe(canonicalRivenStatName("Damage"));
    expect(canonicalRivenStatName("Zoom")).toBe("zoom");
  });

  it("normalizes case and whitespace, tolerates null", () => {
    expect(canonicalRivenStatName(" ATTACK SPEED ")).toBe("fire rate");
    expect(canonicalRivenStatName(null)).toBe("");
  });
});

describe("formatRivenListingStatValue", () => {
  it("prints the sign WFM sends, not the buff or curse side", () => {
    expect(formatRivenListingStatValue({ name: "Zoom", value: -4.4 })).toBe("−4%");
    expect(formatRivenListingStatValue({ name: "Weapon Recoil", value: 4.6 })).toBe("+5%");
    expect(formatRivenListingStatValue({ name: "Critical Damage", value: 110 })).toBe("+110%");
    expect(formatRivenListingStatValue({ name: "Multishot", value: -30.2 })).toBe("−30%");
  });

  it("keeps a decimal when asked to", () => {
    expect(formatRivenListingStatValue({ name: "Critical Damage", value: 152.34 }, 1)).toBe(
      "+152.3%",
    );
    expect(formatRivenListingStatValue({ name: "Zoom", value: -31 }, 1)).toBe("−31%");
  });

  it("prints melee range in metres, with no percent", () => {
    expect(formatRivenListingStatValue({ name: "Range", value: 2.84 })).toBe("+2.8");
    expect(formatRivenListingStatValue({ name: "range", value: -1.2 })).toBe("−1.2");
  });

  it("prints punch through raw and combo duration in seconds", () => {
    expect(formatRivenListingStatValue({ name: "Punch Through", value: 1.24 })).toBe("+1.2");
    expect(formatRivenListingStatValue({ name: "Combo Duration", value: 5.8 })).toBe("+5.8s");
  });

  it("prints faction damage as the multiplier WFM sends", () => {
    expect(formatRivenListingStatValue({ name: "Damage Vs Grineer", value: 0.98 })).toBe("x0.98");
    expect(formatRivenListingStatValue({ name: "damage vs corpus", value: 1.1 })).toBe("x1.10");
  });
});
