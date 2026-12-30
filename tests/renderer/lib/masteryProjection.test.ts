import { describe, expect, it } from "vitest";

import { en } from "../../../src/i18n/en.js";
import { foundryMasteryNote } from "../../../src/lib/masteryProjection.js";
import type { Translator } from "../../../src/lib/i18n.js";

// Mirrors the app translator so the assertions stay against real English copy.
const t: Translator = (key, params = {}) =>
  (en[key] ?? key).replace(/\{(\w+)\}/g, (_match, name: string) => String(params[name] ?? ""));

describe("foundryMasteryNote", () => {
  it("credits Foundry XP when it crosses the next threshold", () => {
    expect(foundryMasteryNote(t, 25, 1_680_000, 20_000, "en")).toBe(
      `Foundry raises potential to MR 26 (+${Number(20_000).toLocaleString("en")} XP)`,
    );
  });

  it("only reports ready XP when no rank threshold changes", () => {
    expect(foundryMasteryNote(t, 25, 1_600_000, 20_000, "en")).toBe(
      `${Number(20_000).toLocaleString("en")} XP ready in Foundry`,
    );
  });

  it("does not credit the Foundry with a rank the banked XP already covers", () => {
    expect(foundryMasteryNote(t, 22, 1_759_845, 36_000, "en")).toBe(
      `${Number(36_000).toLocaleString("en")} XP ready in Foundry`,
    );
  });

  it("formats ready XP for the selected locale", () => {
    expect(foundryMasteryNote(t, 25, 1_600_000, 20_000, "de")).toBe(
      `${Number(20_000).toLocaleString("de")} XP ready in Foundry`,
    );
  });

  it("handles legendary-rank thresholds", () => {
    expect(foundryMasteryNote(t, 29, 2_300_000, 100_000, "en")).toBe(
      `Foundry raises potential to MR 31 (+${Number(100_000).toLocaleString("en")} XP)`,
    );
  });

  it("stays silent without ready XP, a rank or an XP total", () => {
    expect(foundryMasteryNote(t, 25, 1_600_000, 0, "en")).toBeNull();
    expect(foundryMasteryNote(t, null, 1_600_000, 20_000, "en")).toBeNull();
    expect(foundryMasteryNote(t, 25, null, 20_000, "en")).toBeNull();
  });
});
