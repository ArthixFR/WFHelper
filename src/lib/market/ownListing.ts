import { normalizePerTrade, normalizeSubtype } from "../../../config/shared/wfmOrders.js";
import type { OrderBookEntry } from "../wfm/orderBook.js";
import type { OrderType, WfmOrder } from "../../types/market.js";

interface BookView {
  slug: string | null;
  /** Null when the item has no ranks. */
  rank: number | null;
  subtype: string | null;
}

/** The user's own order behind an order book, matched the way the book is filtered. */
export function ownOrderFor(orders: readonly WfmOrder[], view: BookView): WfmOrder | null {
  if (!view.slug) return null;
  const match = orders.find((order) => {
    if (order.itemUrlName !== view.slug || order.platinum <= 0) return false;
    if (view.rank != null && order.modRank !== view.rank) return false;
    if (view.subtype == null) return normalizeSubtype(order.subtype) !== "atragraph";
    return (order.subtype || "intact").toLowerCase() === view.subtype.toLowerCase();
  });
  return match ?? null;
}

/** The book without the user's own listings, which must not count as a rival. */
export function rivalEntries(
  entries: readonly OrderBookEntry[],
  ownUserName: string | null,
): OrderBookEntry[] {
  const own = ownUserName?.toLowerCase();
  return entries.filter((entry) => !own || entry.userName.toLowerCase() !== own);
}

interface OwnStanding {
  perTrade: number;
  unitPlatinum: number;
  /** Rivals with a strictly better price. */
  better: number;
  /** Listing price that equals the best rival, null when there is nothing to change. */
  match: number | null;
  /** Listing price one step ahead of the best rival, null when there is nothing to change. */
  beat: number | null;
}

// Prices are whole platinum per trade, so a ratio of two of them needs this
// much slack before it is rounded.
const EPSILON = 1e-6;

/** Where an own order stands. A bulk order is compared by the price of one item. */
export function ownStanding(
  order: Pick<WfmOrder, "platinum" | "quantity" | "perTrade">,
  side: OrderType,
  rivals: readonly OrderBookEntry[],
): OwnStanding {
  const perTrade = normalizePerTrade(order.perTrade, order.quantity);
  const unit = order.platinum / perTrade;
  const prices = rivals.map((entry) => entry.platinum / entry.perTrade);
  const isBetter = (price: number): boolean =>
    side === "sell" ? price < unit - EPSILON : price > unit + EPSILON;
  const standing = {
    perTrade,
    unitPlatinum: Math.round(unit * 100) / 100,
    better: prices.filter(isBetter).length,
  };
  if (prices.length === 0) return { ...standing, match: null, beat: null };

  const target = (side === "sell" ? Math.min(...prices) : Math.max(...prices)) * perTrade;
  const below = Math.floor(target + EPSILON);
  const above = Math.ceil(target - EPSILON);
  const match = side === "sell" ? below : above;
  const beat = side === "sell" ? above - 1 : below + 1;
  const offer = (price: number): number | null =>
    price < 1 || price === order.platinum ? null : price;
  // A bulk rival's price can fall between two whole prices: matching it already beats it.
  return { ...standing, match: match === beat ? null : offer(match), beat: offer(beat) };
}
