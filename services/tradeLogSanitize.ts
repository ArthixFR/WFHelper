// Strip both live UTF-8 platform glyphs and legacy Latin-1 mojibake.

const PUA_GLYPHS = /[\uE000-\uF8FF\uFFFD]+/g;
const MOJIBAKE_GLYPHS = /[\u00EE\u00EF][\u0080-\u00BF]{2}/g;
const TRAILING_NON_ASCII = /[\u0080-\uFFFF]+$/;

export function stripPlatformGlyphs(value: string): string {
  return stripItemGlyphs(value).replace(TRAILING_NON_ASCII, "").trim();
}

/** Glyphs only: a localized item name may end in an accented letter. */
export function stripItemGlyphs(value: string): string {
  return value
    .replace(PUA_GLYPHS, "")
    .replace(MOJIBAKE_GLYPHS, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** The dialog draws one filled diamond per arcane rank; mods spell theirs out. */
const ARCANE_RANK_PIP = /\uE082/g;
const MAX_ARCANE_RANK = 5;

export function arcaneRankFromPips(value: string): number | null {
  const pips = value.match(ARCANE_RANK_PIP)?.length ?? 0;
  return pips > 0 && pips <= MAX_ARCANE_RANK ? pips : null;
}

// Log framework line, not an item ("11828.904 Script [Info]: Dialog.lua: ...").
export function isLogFrameworkLine(value: string): boolean {
  return (
    /^\d+\.\d+\s/.test(value) ||
    /\[(Info|Error|Warning)\]/.test(value) ||
    /\b[A-Za-z_]+\.lua\b/.test(value)
  );
}

// Dialog::CreateOkCancel arg tail glued to the last item ("..., title= leftItem=/...").
export function stripDialogArgTail(value: string): string {
  return value.replace(/,?\s*\b(?:title|leftItem|rightItem)=.*$/i, "");
}
