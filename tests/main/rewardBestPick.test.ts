import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_REWARD_BEST_PICK,
  REWARD_BEST_PICK_CRITERIA,
  normalizeRewardBestPick,
} from "../../config/shared/rewardBestPick";

type Slot = {
  item: Record<string, unknown> | null;
  price: number | null;
  setPrice: number | null;
};
interface Picker {
  setBestPickRules: (rules: unknown) => void;
  pickBestSlot: (slots: Slot[]) => number;
}

function loadPicker(): Picker {
  const source = readFileSync("renderer/overlay.js", "utf8");
  return runInNewContext(`${source}\n({ setBestPickRules, pickBestSlot });`, {
    URLSearchParams,
    window: {
      location: { search: "?mode=editor&kind=reward" },
      overlay: {},
      overlayI18n: { t: (key: string) => key },
    },
    document: { addEventListener: vi.fn(), getElementById: () => null },
    requestAnimationFrame: vi.fn(),
    getComputedStyle: () => ({}),
  }) as Picker;
}

const part = (fields: Record<string, unknown> = {}) => ({
  name: "Part",
  partOwnedCount: 1,
  partRequiredCount: 1,
  ducats: 15,
  ...fields,
});
const on = (...criteria: string[]) =>
  normalizeRewardBestPick(criteria.map((criterion) => ({ criterion, enabled: true })));

describe("reward best-pick setting", () => {
  it("defaults to the part price alone, in the order the card always used", () => {
    expect(normalizeRewardBestPick(undefined)).toEqual(DEFAULT_REWARD_BEST_PICK);
    expect(DEFAULT_REWARD_BEST_PICK.filter((rule) => rule.enabled)).toEqual([
      { criterion: "partPrice", enabled: true },
    ]);
  });

  it("keeps the saved order and appends the criteria it lacks switched off", () => {
    const rules = normalizeRewardBestPick([
      { criterion: "missingPart", enabled: true },
      { criterion: "bogus", enabled: true },
      { criterion: "missingPart", enabled: false },
      { criterion: "setPrice", enabled: "yes" },
    ]);
    expect(rules.map((rule) => rule.criterion)).toEqual([
      "missingPart",
      "setPrice",
      ...REWARD_BEST_PICK_CRITERIA.filter((c) => c !== "missingPart" && c !== "setPrice"),
    ]);
    expect(rules.filter((rule) => rule.enabled).map((rule) => rule.criterion)).toEqual([
      "missingPart",
    ]);
  });

  it("switches the part price back on when a save leaves every criterion off", () => {
    const rules = normalizeRewardBestPick([{ criterion: "ducats", enabled: false }]);
    expect(rules.filter((rule) => rule.enabled).map((rule) => rule.criterion)).toEqual([
      "partPrice",
    ]);
  });
});

describe("reward card crown", () => {
  const picker = loadPicker();

  it("crowns the dearest part and keeps the leftmost card on a tie", () => {
    picker.setBestPickRules(DEFAULT_REWARD_BEST_PICK);
    const slots: Slot[] = [
      { item: part(), price: 20, setPrice: 300 },
      { item: part(), price: 45, setPrice: 90 },
      { item: part(), price: 45, setPrice: 400 },
    ];
    expect(picker.pickBestSlot(slots)).toBe(1);
  });

  it("waits for a card's price and skips empty slots", () => {
    picker.setBestPickRules(DEFAULT_REWARD_BEST_PICK);
    expect(
      picker.pickBestSlot([
        { item: part(), price: null, setPrice: null },
        { item: null, price: null, setPrice: null },
      ]),
    ).toBe(-1);
    expect(
      picker.pickBestSlot([
        { item: part(), price: null, setPrice: null },
        { item: part(), price: 0, setPrice: 0 },
      ]),
    ).toBe(1);
  });

  it("puts a part I still need first and breaks the tie on price", () => {
    picker.setBestPickRules(on("missingPart", "partPrice"));
    const slots: Slot[] = [
      { item: part(), price: 80, setPrice: 0 },
      { item: part({ partOwnedCount: 0 }), price: 5, setPrice: 0 },
      { item: part({ partOwnedCount: 1, partRequiredCount: 2 }), price: 12, setPrice: 0 },
      // Being built in the foundry already covers it.
      { item: part({ partOwnedCount: 0, building: true }), price: 60, setPrice: 0 },
    ];
    expect(picker.pickBestSlot(slots)).toBe(2);
  });

  it("ranks by set price, unmastered gear or ducats when asked", () => {
    const slots: Slot[] = [
      { item: part({ ducats: 100 }), price: 30, setPrice: 50 },
      { item: part({ mastered: false, ducats: 15 }), price: 10, setPrice: 200 },
      { item: part({ mastered: true, ducats: 45 }), price: 60, setPrice: 0 },
    ];
    picker.setBestPickRules(on("setPrice"));
    expect(picker.pickBestSlot(slots)).toBe(1);
    picker.setBestPickRules(on("ducats"));
    expect(picker.pickBestSlot(slots)).toBe(0);
    picker.setBestPickRules(on("unmastered"));
    expect(picker.pickBestSlot(slots)).toBe(1);
  });

  it("falls back to the part price for rules it cannot read", () => {
    picker.setBestPickRules([{ criterion: "unknown", enabled: true }]);
    expect(
      picker.pickBestSlot([
        { item: part(), price: 10, setPrice: 900 },
        { item: part(), price: 11, setPrice: 0 },
      ]),
    ).toBe(1);
  });
});
