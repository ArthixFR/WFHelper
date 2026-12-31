// Riven stats that share one attribute under several display/OCR/locTag
// names; compare via this canonical form, never by substring.
/** @type {Record<string, string>} */
const STAT_NAME_CANON = {
  "attack speed": "fire rate",
  "melee damage": "damage",
  "critical chance for slide attack": "slide attack",
  slide: "slide attack",
  recoil: "weapon recoil",
  magazine: "magazine capacity",
  "heavy attack": "heavy attack efficiency",
};

/** @param {string | null | undefined} name */
export function canonicalRivenStatName(name) {
  const n = (name || "").toLowerCase().trim();
  return STAT_NAME_CANON[n] || n;
}

// Stats the game shows as raw values, not percents: "+2.8 Range",
// "+1.2 Punch Through", "+12 Initial Combo", "+5.8s Combo Duration".
// WFM calls initial combo "channeling_damage".
/** @type {Map<string, string>} */
const FLAT_STAT_UNITS = new Map([
  ["range", ""],
  ["punch through", ""],
  ["initial combo", ""],
  ["channeling damage", ""],
  ["combo duration", "s"],
]);

/** @param {string | null | undefined} name */
function flatStatUnit(name) {
  return FLAT_STAT_UNITS.get(canonicalRivenStatName((name || "").replace(/_/g, " "))) ?? null;
}

/** @param {string | null | undefined} name */
export function isFlatRivenStat(name) {
  return flatStatUnit(name) != null;
}

/** The suffix a stat's value takes: "%" for most, "s" or nothing for raw ones. */
/** @param {string | null | undefined} name */
export function rivenStatUnit(name) {
  return flatStatUnit(name) ?? "%";
}

// WFM sends the in-game signed value (zoom -4.4, recoil 4.6) and faction
// damage as a multiplier (0.98), whether the stat is a buff or a curse.
/**
 * @param {{ name?: string | null, value: number }} stat
 * @param {number} [percentDecimals]
 */
export function formatRivenListingStatValue(stat, percentDecimals = 0) {
  if (/^Damage Vs /i.test(stat.name || "")) return `x${stat.value.toFixed(2)}`;
  const sign = stat.value < 0 ? "−" : "+";
  if (isFlatRivenStat(stat.name)) {
    return `${sign}${Math.abs(Math.round(stat.value * 10) / 10)}${rivenStatUnit(stat.name)}`;
  }
  const scale = 10 ** percentDecimals;
  return `${sign}${Math.abs(Math.round(stat.value * scale) / scale)}%`;
}
