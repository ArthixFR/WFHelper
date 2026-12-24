// `name` is English and stays the join key for warframe.market, OCR and every
// by-name lookup. `displayName` exists only when the active game language moved
// it, so every user-facing label reads through here and nothing else.
export function itemLabel(
  item: { name?: string | null; displayName?: string | null } | null | undefined,
): string {
  if (!item) return "";
  return item.displayName || item.name || "";
}

/** The English name behind a localized label, or "" when the label is that name.
 *  Traders list and search in English whatever language the client speaks. */
export function englishNameBehind(
  item: { name?: string | null; displayName?: string | null } | null | undefined,
): string {
  const english = item?.name ?? "";
  return itemLabel(item) === english ? "" : english;
}

// One shared collator: localeCompare builds a fresh one per call, which
// dominates sorts over thousands of rows.
const LABEL_COLLATOR = new Intl.Collator();

/** Orders rows by the label the user sees, not the English join key. */
export function compareItemLabels(
  a: { name?: string | null; displayName?: string | null },
  b: { name?: string | null; displayName?: string | null },
): number {
  return LABEL_COLLATOR.compare(itemLabel(a), itemLabel(b));
}
