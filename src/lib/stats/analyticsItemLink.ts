import { makeItemRefResolver } from "./tradeAnalytics.js";
import { relicGroupForDisplayName } from "../relic/relicInventory.js";
import type { RelicDatabase } from "../../types/relics.js";
import type { ItemDbLookup, WfmItemsLookup } from "../../types/ipc.js";

export interface AnalyticsItemLink {
  resolve: (key: string, name: string) => string | null;
  open: (uniqueName: string) => void;
  /** The row's name in the game language; `name` stays the English join key. */
  label: (key: string, name: string) => string;
}

/** An analytics row's key may be a market slug, an internal name or a display
 *  name, so it goes to the resolver as all three. */
export function createAnalyticsItemResolver(
  itemDb: ItemDbLookup,
  wfmItems: WfmItemsLookup,
  relicDb: RelicDatabase | null,
): AnalyticsItemLink["resolve"] {
  const resolveRef = makeItemRefResolver(itemDb, wfmItems);
  return (key, name) => {
    const direct = resolveRef({
      internalName: (key ?? "").trim(),
      wfmSlug: (key ?? "").trim(),
      displayName: (name ?? "").trim(),
    });
    if (direct) return direct;
    // warframe.market sells one listing per relic while DE keys every refinement
    // with a metal suffix, so a relic gameRef is never an item database key.
    return relicGroupForDisplayName(relicDb, name ?? "")?.qualities.intact?.uniqueName ?? null;
  };
}

export function createAnalyticsItemLabeler(
  itemDb: ItemDbLookup,
  relicDb: RelicDatabase | null,
  resolve: AnalyticsItemLink["resolve"],
  relicSuffix: string,
): AnalyticsItemLink["label"] {
  return (key, name) => {
    const relic = relicGroupForDisplayName(relicDb, name);
    if (relic) return `${relic.name} ${relicSuffix}`;
    const uniqueName = resolve(key, name);
    const entry = uniqueName ? itemDb[uniqueName] : undefined;
    if (!entry?.name || !entry.displayName) return name;
    // A listing may add to the item it points at: "... Set", "... (Veiled)".
    const extra = name.toLowerCase().startsWith(`${entry.name.toLowerCase()} `)
      ? name.slice(entry.name.length)
      : "";
    return `${entry.displayName}${extra}`;
  };
}
