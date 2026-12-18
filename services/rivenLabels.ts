// Riven card label templates in the game language. The bundled name tables lag
// behind DE's export for the newest rolls, so those are read from DE's own string
// table, keeping only the riven labels rather than the whole multi-MB table.

import { pickPepDictKeys, readPepExport } from "./bundledGameData";
import { getGameLocale, localizeName } from "./gameLocale";

const cache = new Map<string, Record<string, string>>();
let rivenLocTags: string[] | null = null;

function allRivenLocTags(): string[] {
  if (rivenLocTags) return rivenLocTags;
  const upgrades = (readPepExport("ExportUpgrades") ?? {}) as Record<
    string,
    { upgradeEntries?: Array<{ upgradeValues?: Array<{ locTag?: unknown }> }> }
  >;
  const tags = new Set<string>();
  for (const [key, mod] of Object.entries(upgrades)) {
    if (!key.includes("/Randomized/")) continue;
    for (const entry of mod.upgradeEntries ?? []) {
      for (const value of entry.upgradeValues ?? []) {
        if (typeof value.locTag === "string") tags.add(value.locTag);
      }
    }
  }
  rivenLocTags = [...tags];
  return rivenLocTags;
}

/** The label template ("|val|% Weak Point Damage") a client in the active game
 *  language prints, or "" when it prints the English one. */
export function rivenLabelTemplate(locTag: string): string {
  const named = localizeName(locTag, "");
  if (named) return named;
  const locale = getGameLocale();
  if (locale === "en") return "";
  let table = cache.get(locale);
  if (!table) {
    table = pickPepDictKeys(locale, allRivenLocTags());
    cache.set(locale, table);
  }
  return table[locTag] ?? "";
}
