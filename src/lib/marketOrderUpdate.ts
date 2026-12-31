import { tradeInvoke } from "./ipc.js";
import { isIpcError } from "./ipcGuards.js";
import { invalidateMarketOrdersRefresh } from "./marketOrdersSync.js";
import { marketOrders, tryLockOrders, unlockOrders } from "../stores/market.js";
import type { WfmOrder } from "../types/market.js";

type MarketOrderUpdateOutcome = { status: "ok" | "busy" } | { status: "error"; error: string };

/** Sends one change to warframe.market and patches the list in place: a refetch
 *  would resort it mid-edit. "busy" means another write to this order is in flight. */
export async function updateMarketOrder(
  order: WfmOrder,
  updates: { platinum?: number; quantity?: number; visible?: boolean },
): Promise<MarketOrderUpdateOutcome> {
  if (!tryLockOrders([order.id])) return { status: "busy" };
  try {
    const result = await tradeInvoke("wfmUpdateOrder", order.id, updates);
    if (isIpcError(result)) return { status: "error", error: result.error };
    // A list read sent before this write would put the old values back.
    invalidateMarketOrdersRefresh();
    const patch = (entry: WfmOrder): WfmOrder =>
      entry.id === order.id ? { ...entry, ...updates } : entry;
    marketOrders.update((state) => ({ sell: state.sell.map(patch), buy: state.buy.map(patch) }));
    return { status: "ok" };
  } finally {
    unlockOrders([order.id]);
  }
}
