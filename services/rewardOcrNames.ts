// A localized client prints reward names in its own language, while every result
// stays keyed by the English name. Each reward gets extra pool entries carrying
// the client's spelling as `ocrName`, so the matcher reads either and reports English.

import { hasQuantityPrefix } from "../config/shared/quantityPrefix";
import { foldDiacritics } from "../config/shared/textNormalize";
import { isLocalizingNames } from "./gameLocale";
import { localizedBlueprintName, localizedNameFields } from "./itemDatabase";
import type { SortedItem } from "./rewardScannerMatch";

const QUANTITY_HEAD = /^\d+\s*x\s+/i;
const BLUEPRINT_TAIL = / Blueprint$/;

function comparable(value: string): string {
  return foldDiacritics(value).toLowerCase().replace(/\s+/g, " ").trim();
}

// Part tails a derived spelling may stand on: "Receiver", "Chassis Blueprint".
const MAX_TAIL_WORDS = 2;
// A tail such as "Handle" is "Garde" on one weapon and "Manche" on another, so
// the commoner client spellings are all kept, not just the top one.
const MAX_SPELLINGS_PER_TAIL = 3;

type TailSpellings = ReadonlyMap<string, readonly string[]>;

/**
 * The client's part words, learned from the rewards the dictionary does name:
 * "Corinth Prime Receiver" -> "Corinth Prime - Culasse" teaches "Receiver" ->
 * " - Culasse". A Prime newer than the shipped dictionary reaches the client
 * long before the next build does, and its parts follow the same pattern.
 */
function learnTailSpellings(items: readonly SortedItem[]): TailSpellings {
  const votes = new Map<string, Map<string, number>>();
  for (const item of items) {
    if (QUANTITY_HEAD.test(item.name)) continue;
    const uniqueName = typeof item.uniqueName === "string" ? item.uniqueName : null;
    const localized = localizedNameFields(uniqueName, item.name).displayName;
    if (!localized) continue;
    const words = item.name.split(" ");
    for (let tailWords = 1; tailWords <= MAX_TAIL_WORDS && tailWords < words.length; tailWords++) {
      const base = words.slice(0, words.length - tailWords).join(" ");
      if (comparable(localized.slice(0, base.length)) !== comparable(base)) continue;
      const suffix = localized.slice(base.length);
      // The base must end on a word boundary: "Fang" is no prefix of "Fangs".
      if (!suffix.trim() || /^[\p{L}\p{N}]/u.test(suffix)) break;
      const tail = words.slice(words.length - tailWords).join(" ");
      const counts = votes.get(tail) ?? new Map<string, number>();
      counts.set(suffix, (counts.get(suffix) ?? 0) + 1);
      votes.set(tail, counts);
      break;
    }
  }
  const learned = new Map<string, string[]>();
  for (const [tail, counts] of votes) {
    const ranked = [...counts].sort((a, b) => b[1] - a[1]);
    // A lone vote is one item's quirk, not the client's word for the part.
    const kept = ranked.filter(([, count], index) => index === 0 || count >= 2);
    learned.set(
      tail,
      kept.slice(0, MAX_SPELLINGS_PER_TAIL).map(([suffix]) => suffix),
    );
  }
  return learned;
}

/** Spellings built from the learned part words, for a reward the dictionary lacks. */
function derivedSpellings(name: string, tails: TailSpellings): string[] {
  if (QUANTITY_HEAD.test(name)) return [];
  const words = name.split(" ");
  // Longest tail first: "Chassis Blueprint" is one part, not "Chassis" plus a blueprint.
  for (let tailWords = Math.min(MAX_TAIL_WORDS, words.length - 1); tailWords >= 1; tailWords--) {
    const tail = words.slice(words.length - tailWords).join(" ");
    const suffixes = tails.get(tail);
    if (!suffixes) continue;
    const base = words.slice(0, words.length - tailWords).join(" ");
    return suffixes.map((suffix) => `${base}${suffix}`);
  }
  // A whole-item blueprint carries only DE's blueprint word: "X Prime (Schéma)".
  if (BLUEPRINT_TAIL.test(name)) return [localizedBlueprintName(name.replace(BLUEPRINT_TAIL, ""))];
  return [];
}

/** The client's spellings of one reward; empty when it prints the English name. */
export function localizedRewardSpellings(
  name: string,
  uniqueName: string | null,
  tails: TailSpellings = new Map(),
): string[] {
  const localized = localizedNameFields(uniqueName, name).displayName;
  if (!localized) {
    return derivedSpellings(name, tails).flatMap((spelling) => withBlueprintWord(name, spelling));
  }

  // DE names the item, not the stack: "2X Forma Blueprint" loses its "2X".
  const head = QUANTITY_HEAD.exec(name)?.[0] ?? "";
  const base = head && !hasQuantityPrefix(localized) ? `${head}${localized}` : localized;
  return withBlueprintWord(name, base);
}

function withBlueprintWord(name: string, base: string): string[] {
  const spellings = [base];

  // A component reward resolves to the part it builds, whose name lacks the
  // blueprint word the English card prints. Both spellings are kept: which one
  // the card shows is the client's choice, not the dictionary's.
  if (BLUEPRINT_TAIL.test(name)) {
    const marker = comparable(localizedBlueprintName(""));
    if (marker && !comparable(base).includes(marker)) {
      spellings.push(localizedBlueprintName(base));
    }
  }
  return spellings;
}

/** The English pool plus one entry per localized spelling of each reward. */
export function withLocalizedRewardNames(items: readonly SortedItem[]): SortedItem[] {
  const pool: SortedItem[] = [...items];
  if (!isLocalizingNames()) return pool;
  const tails = learnTailSpellings(items);
  for (const item of items) {
    const uniqueName = typeof item.uniqueName === "string" ? item.uniqueName : null;
    for (const spelling of localizedRewardSpellings(item.name, uniqueName, tails)) {
      if (comparable(spelling) === comparable(item.name)) continue;
      pool.push({ ...item, ocrName: spelling });
    }
  }
  return pool;
}
