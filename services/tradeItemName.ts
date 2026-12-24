import { parseTradedItemName, withTradedItemRank } from "../config/shared/tradeItemName";
import { englishNamesFor } from "./gameLocale";
import { TRADE_DIALOG_TEXTS, type TradeDialogTexts } from "./tradeDialogTexts";
import * as wfmCatalog from "./wfmCatalog";

export function lookupTradedCatalogItem(
  displayName: string,
): ReturnType<typeof wfmCatalog.lookupByName> {
  const { baseName } = parseTradedItemName(displayName);
  if (!baseName) return null;
  return (
    wfmCatalog.lookupByName(baseName) ||
    wfmCatalog.lookupByName(baseName.replace(/ Blueprint$/i, ""))
  );
}

const TAG_TAIL = /^(.+?)\s*\(([^()]*)\)$/;

/** A traded item's English name, or the name as it came when nothing knows it.
 *  The ledger, the price cache and warframe.market all join on English. */
export function englishTradedName(name: string, locale: TradeDialogTexts["locale"]): string {
  const wording = TRADE_DIALOG_TEXTS.find((texts) => texts.locale === locale)?.names;
  if (!wording) return name;

  const translate = (localized: string): string | null => {
    const candidates = englishNamesFor(locale, localized);
    if (candidates.length < 2) return candidates[0] ?? null;
    // One client name, two items: only a tradable one can be in a trade.
    const tradable = candidates.filter((candidate) => wfmCatalog.lookupByName(candidate));
    return tradable.length === 1 ? tradable[0] : null;
  };

  const whole = translate(name);
  if (whole) return whole;

  const relic = wording.relic.exec(name);
  if (relic) return `${wording.relicEras[relic[1].toLowerCase()] ?? relic[1]} ${relic[2]} Relic`;

  // DE leaves many item names in English, so a miss inside a wording keeps the part.
  const blueprint = wording.blueprint.exec(name);
  if (blueprint) return `${translate(blueprint[1]) ?? blueprint[1]} Blueprint`;

  const tagged = TAG_TAIL.exec(name);
  const rank = parseTradedItemName(name).rank;
  if (!tagged || rank == null) return name;
  const base = tagged[1];
  const english = translate(base);
  if (!/riven/i.test(tagged[2])) return `${english ?? base} (RANK ${rank})`;
  if (english) return `${english} (RIVEN RANK ${rank})`;
  // An unveiled riven reads "<weapon> <roll>", and only the weapon has a translation.
  const cut = base.lastIndexOf(" ");
  const weapon = cut > 0 ? translate(base.slice(0, cut)) : null;
  return `${weapon ? `${weapon}${base.slice(cut)}` : base} (RIVEN RANK ${rank})`;
}

const ARCANE_GAME_REF = /\/CosmeticEnhancers\//i;

/** The dialog shows an arcane's rank as diamonds, so one without any is rank 0.
 *  Left untagged it would match and price like any rank of the same arcane. */
function withArcaneRankZero(name: string): string {
  if (parseTradedItemName(name).rank != null) return name;
  const gameRef = lookupTradedCatalogItem(name)?.gameRef;
  return gameRef && ARCANE_GAME_REF.test(gameRef) ? withTradedItemRank(name, 0) : name;
}

/** The items of a dialog as the ledger and warframe.market know them. */
export function withCatalogItemNames<
  T extends { locale: TradeDialogTexts["locale"]; items: Array<{ displayName: string }> },
>(trade: T): T {
  return {
    ...trade,
    items: trade.items.map((item) => ({
      ...item,
      displayName: withArcaneRankZero(englishTradedName(item.displayName, trade.locale)),
    })),
  };
}
