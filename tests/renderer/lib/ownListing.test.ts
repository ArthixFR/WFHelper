import { describe, expect, it } from "vitest";

import { ownOrderFor, ownStanding, rivalEntries } from "../../../src/lib/market/ownListing.js";
import type { OrderBookEntry } from "../../../src/lib/wfm/orderBook.js";
import type { WfmOrder } from "../../../src/types/market.js";

function entry(platinum: number, overrides: Partial<OrderBookEntry> = {}): OrderBookEntry {
  const perTrade = overrides.perTrade ?? 1;
  return {
    userName: "Rival",
    status: "ingame",
    platinum,
    quantity: perTrade,
    perTrade,
    unitPlatinum: Math.round((platinum / perTrade) * 100) / 100,
    rank: null,
    avatar: null,
    ...overrides,
  };
}

function order(overrides: Partial<WfmOrder> = {}): WfmOrder {
  return {
    id: "own",
    orderType: "sell",
    platinum: 95,
    quantity: 1,
    visible: true,
    modRank: null,
    subtype: null,
    itemId: null,
    itemName: "Fixture",
    itemUrlName: "fixture",
    itemThumb: null,
    ...overrides,
  };
}

describe("ownOrderFor", () => {
  const view = { slug: "fixture", rank: null, subtype: null };

  it("only takes an order for the same item and rank", () => {
    const ranked = [order({ id: "r0", modRank: 0 }), order({ id: "r10", modRank: 10 })];
    expect(ownOrderFor(ranked, { ...view, rank: 10 })?.id).toBe("r10");
    expect(ownOrderFor(ranked, { ...view, rank: 5 })).toBeNull();
    expect(ownOrderFor([order()], { ...view, slug: "other" })).toBeNull();
    expect(ownOrderFor([order()], { ...view, slug: null })).toBeNull();
  });

  it("follows the refinement and variant rules of the order book", () => {
    const relics = [order({ id: "intact" }), order({ id: "radiant", subtype: "radiant" })];
    expect(ownOrderFor(relics, { ...view, subtype: "radiant" })?.id).toBe("radiant");
    expect(ownOrderFor(relics, { ...view, subtype: "intact" })?.id).toBe("intact");
    expect(ownOrderFor([order({ subtype: "atragraph" })], view)).toBeNull();
  });
});

describe("rivalEntries", () => {
  it("drops the user's own listings, whatever their casing", () => {
    const book = [entry(80, { userName: "Julien" }), entry(85)];
    expect(rivalEntries(book, "julien")).toEqual([book[1]]);
    expect(rivalEntries(book, null)).toEqual(book);
  });
});

describe("ownStanding", () => {
  it("counts cheaper sellers and offers to match or undercut the cheapest", () => {
    expect(ownStanding(order(), "sell", [entry(85), entry(90), entry(95), entry(99)])).toEqual({
      perTrade: 1,
      unitPlatinum: 95,
      better: 2,
      match: 85,
      beat: 84,
    });
  });

  it("offers the higher price when the order is the cheapest", () => {
    const standing = ownStanding(order({ platinum: 80 }), "sell", [entry(85)]);
    expect(standing).toMatchObject({ better: 0, match: 85, beat: 84 });
  });

  it("never offers the price the order already has", () => {
    expect(ownStanding(order({ platinum: 85 }), "sell", [entry(85)])).toMatchObject({
      better: 0,
      match: null,
      beat: 84,
    });
    expect(ownStanding(order({ platinum: 84 }), "sell", [entry(85)])).toMatchObject({
      match: 85,
      beat: null,
    });
  });

  it("never goes below one platinum", () => {
    expect(ownStanding(order({ platinum: 3 }), "sell", [entry(1)])).toMatchObject({
      match: 1,
      beat: null,
    });
  });

  it("goes the other way for a buy order", () => {
    expect(ownStanding(order({ platinum: 40 }), "buy", [entry(50), entry(35)])).toMatchObject({
      better: 1,
      match: 50,
      beat: 51,
    });
  });

  it("offers nothing without a rival", () => {
    expect(ownStanding(order(), "sell", [])).toMatchObject({ better: 0, match: null, beat: null });
  });

  it("compares a bulk order by the price of one item and offers a price per trade", () => {
    const own = order({ platinum: 60, quantity: 12, perTrade: 6 });
    expect(ownStanding(own, "sell", [entry(9), entry(11)])).toEqual({
      perTrade: 6,
      unitPlatinum: 10,
      better: 1,
      match: 54,
      beat: 53,
    });
  });

  it("offers one price when a bulk rival falls between two whole prices", () => {
    // 100 for 3 is 33.33 each, so 33 is both the closest and an undercut.
    const bulk = entry(100, { perTrade: 3 });
    expect(ownStanding(order({ platinum: 40 }), "sell", [bulk])).toMatchObject({
      better: 1,
      match: null,
      beat: 33,
    });
    expect(
      ownStanding(order({ platinum: 120, quantity: 3, perTrade: 3 }), "sell", [bulk]),
    ).toMatchObject({ match: 100, beat: 99 });
  });
});
