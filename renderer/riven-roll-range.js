// A riven value is its base times a roll factor from 0.9 to 1.1, linear in the
// roll quality, so the value read off the card and its roll give the whole range.

const LOW = 0.9;
const SPAN = 0.2;

/**
 * @typedef {object} RangeStat
 * @property {number | null | undefined} [value]
 * @property {number | null | undefined} [rollFloat]
 * @property {boolean | undefined} [multiplier]
 * @property {boolean | undefined} [positive]
 */

/** @param {number} value */
function decimalsOf(value) {
  const text = String(value);
  const dot = text.indexOf(".");
  return dot < 0 ? 0 : text.length - dot - 1;
}

/**
 * This stat's weakest and strongest roll at the card's rank, or null. A curse's
 * strongest roll is its harshest penalty, which a multiplier reads as its lowest.
 * @param {RangeStat | null | undefined} stat
 * @returns {{ weak: number; strong: number; decimals: number } | null}
 */
export function rollRange(stat) {
  if (!stat || typeof stat.value !== "number" || typeof stat.rollFloat !== "number") return null;
  if (!Number.isFinite(stat.value) || !Number.isFinite(stat.rollFloat)) return null;
  const roll = Math.max(0, Math.min(1, stat.rollFloat));
  const factor = LOW + SPAN * roll;
  // A multiplier reads x(1 + v): only v scales with the roll.
  const offset = stat.multiplier ? 1 : 0;
  const base = (stat.value - offset) / factor;
  const decimals = Math.max(stat.multiplier ? 2 : 1, decimalsOf(stat.value));
  return { weak: offset + base * LOW, strong: offset + base * (LOW + SPAN), decimals };
}
