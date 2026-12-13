// The drop tables (drops.warframestat.us) only speak English, and the app keeps
// that English as the join key for item links, relic links and enemy links.
// This puts the game-language name next to it, from DE's own dictionaries:
// item names through the item database, everything else (nodes, planets,
// enemies, syndicates, quest objectives) by matching DE's English string.
// Words DE has no entry for ("Rotation A", "Level 5 - 15", rarity) stay English
// here; the renderer translates them with the app catalogue.

import type { DropKind, DropRow } from "../config/shared/dropTypes";
import { stripQuantityPrefix } from "../config/shared/quantityPrefix";
import { normalizeErrorMessage } from "../config/shared/errors";
import { readPepDict } from "./bundledGameData";
import { DEFAULT_GAME_LOCALE, getGameLocale, onGameLocaleChange } from "./gameLocale";
import * as itemDatabase from "./itemDatabase";
import { withScope } from "./logger";

const log = withScope("dropLocalize");

type Dict = Readonly<Record<string, string>>;

interface PhraseTable {
  locale: string;
  dict: Dict;
}

let table: PhraseTable | null = null;
let englishIndex: Map<string, Array<{ key: string; english: string }>> | null = null;
const phraseCache = new Map<string, string | null>();
let rowCache = new WeakMap<DropRow, { item: string | null; place: string | null }>();

onGameLocaleChange(() => {
  table = null;
  phraseCache.clear();
  rowCache = new WeakMap();
});

// Markup and value slots ("|val|", "<DT_FIRE>") belong to stat templates, not names.
const NOT_A_NAME = /[|<>]/;

function buildEnglishIndex(): Map<string, Array<{ key: string; english: string }>> {
  if (englishIndex) return englishIndex;
  const index = new Map<string, Array<{ key: string; english: string }>>();
  try {
    const en = readPepDict("en") ?? {};
    for (const [key, value] of Object.entries(en)) {
      if (typeof value !== "string" || !value || value.length > 80 || NOT_A_NAME.test(value)) {
        continue;
      }
      const lower = value.trim().toLowerCase();
      const bucket = index.get(lower);
      if (bucket) bucket.push({ key, english: value });
      else index.set(lower, [{ key, english: value }]);
    }
  } catch (err) {
    log.warn("English dictionary unreadable:", normalizeErrorMessage(err));
  }
  englishIndex = index;
  return index;
}

function activeTable(): PhraseTable | null {
  const locale = getGameLocale();
  if (locale === DEFAULT_GAME_LOCALE) return null;
  if (table?.locale === locale) return table;
  let dict: Dict = {};
  try {
    dict = readPepDict(locale) ?? {};
  } catch (err) {
    log.warn(`${locale} dictionary unreadable:`, normalizeErrorMessage(err));
  }
  table = { locale, dict };
  return table;
}

function isAllCaps(value: string): boolean {
  return /\p{L}/u.test(value) && value === value.toLocaleUpperCase();
}

// DE stores some names in capitals (mission types, a few resources); the drop
// table does not. Sentence case reads right in every language, where title case
// would capitalise French and German articles ("Obligations De Dettes").
function sentenceCase(value: string, locale: string): string {
  const lower = value.toLocaleLowerCase(locale);
  return lower.replace(/\p{L}/u, (letter) => letter.toLocaleUpperCase(locale));
}

/** DE's translation of one English string, or null when DE has none. */
function localizePhrase(english: string): string | null {
  const active = activeTable();
  const text = english.trim();
  if (!active || !text) return null;
  const cached = phraseCache.get(text);
  if (cached !== undefined) return cached;

  const candidates = buildEnglishIndex().get(text.toLowerCase()) ?? [];
  // A string written exactly as the table writes it is the likelier meaning.
  const ordered = [
    ...candidates.filter((entry) => entry.english === text),
    ...candidates.filter((entry) => entry.english !== text),
  ];
  let result: string | null = null;
  for (const { key } of ordered) {
    const value = active.dict[key];
    if (typeof value !== "string" || !value.trim() || NOT_A_NAME.test(value)) continue;
    result =
      isAllCaps(value) && !isAllCaps(text) ? sentenceCase(value, active.locale) : value.trim();
    break;
  }
  phraseCache.set(text, result);
  return result;
}

const BLUEPRINT_SUFFIX = /\s+Blueprint$/i;

function localizeItemBase(name: string): string | null {
  const resolved = itemDatabase.lookupItemByNameOrSlug(name, null);
  const fromDb = resolved
    ? itemDatabase.localizedNameFields(resolved.uniqueName, resolved.item.name || name).displayName
    : undefined;
  if (fromDb) return fromDb;
  const phrase = localizePhrase(name);
  if (phrase) return phrase;
  if (BLUEPRINT_SUFFIX.test(name)) {
    const product = localizeItemBase(name.replace(BLUEPRINT_SUFFIX, ""));
    if (product) return itemDatabase.localizedBlueprintName(product);
  }
  return null;
}

const RELIC_NAME = /^(Lith|Meso|Neo|Axi|Requiem|Vanguard)\s+(\S+)\s+Relic$/i;
const RELIC_NAME_KEY = "/Lotus/Language/Relics/VoidProjectionName";

// Relics carry no name of their own in DE's tables, only the era and the
// category that DE's "|ERA| |CATEGORY| Relic" pattern puts in place.
function localizeRelicName(name: string): string | null {
  const match = RELIC_NAME.exec(name);
  const pattern = activeTable()?.dict[RELIC_NAME_KEY];
  if (!match || !pattern || !pattern.includes("|ERA|")) return null;
  const [, era, category] = match;
  return pattern
    .replace("|ERA|", localizePhrase(era) ?? era)
    .replace("|CATEGORY|", category)
    .trim();
}

/** Game-language item name for a drop row, keeping a "10X" count in front. */
export function localizeDropItem(name: string): string | null {
  const active = activeTable();
  if (!name || !active) return null;
  const base = stripQuantityPrefix(name);
  const prefix = name.slice(0, name.length - base.length);
  let localized = localizeRelicName(base) ?? localizeItemBase(base) ?? localizeSegments(base);
  if (localized && isAllCaps(localized) && !isAllCaps(base)) {
    localized = sentenceCase(localized, active.locale);
  }
  return localized && localized !== base ? prefix + localized : null;
}

// Rotation, stage and level wording is left in English for the renderer.
const STRUCTURAL =
  /^(?:Rotation [A-Z]|(?:Final )?Stage(?: \d+(?: of \d+)?)?|Level\s+\d+\s*-\s*\d+)$/i;
const SEGMENT_SPLIT = /(\s*\(\s*|\s*\)\s*|,\s+|:\s+)/;

/** Translates each name between brackets, commas and colons on its own. */
function localizeSegments(text: string): string | null {
  const parts = text.split(SEGMENT_SPLIT);
  let changed = false;
  const out = parts.map((part, index) => {
    // Odd indexes are the delimiters the split kept.
    if (index % 2 === 1 || !part.trim() || STRUCTURAL.test(part.trim())) return part;
    const localized = localizePhrase(part);
    if (localized && localized !== part) {
      changed = true;
      return localized;
    }
    return part;
  });
  return changed ? out.join("") : null;
}

const BOUNTY_PLACE = /^(Level\s+\d+\s*-\s*\d+\s+)(.+?)( Bounty)?((?:,|\s\().*)?$/i;

/** Game-language place for a drop row; English rotation and level words survive. */
export function localizeDropPlace(place: string, kind: DropKind): string | null {
  if (!place || !activeTable()) return null;
  if (kind === "relic") return localizeDropItem(place);
  if (kind === "bounty") {
    const match = BOUNTY_PLACE.exec(place);
    if (match) {
      const [, level, name, bounty = "", rest = ""] = match;
      const localizedName = localizePhrase(name) ?? localizeSegments(name);
      const localizedRest = rest ? (localizeSegments(rest) ?? rest) : "";
      const composed = `${level}${localizedName ?? name}${bounty}${localizedRest}`;
      return composed !== place ? composed : null;
    }
  }
  const whole = localizePhrase(place);
  if (whole && whole !== place) return whole;
  return localizeSegments(place);
}

/** The row with its game-language names, or the row itself when nothing moved. */
export function withLocalizedNames(row: DropRow): DropRow {
  if (!activeTable()) return row;
  let cached = rowCache.get(row);
  if (!cached) {
    cached = { item: localizeDropItem(row.item), place: localizeDropPlace(row.place, row.kind) };
    rowCache.set(row, cached);
  }
  if (!cached.item && !cached.place) return row;
  return {
    ...row,
    ...(cached.item ? { itemDisplay: cached.item } : {}),
    ...(cached.place ? { placeDisplay: cached.place } : {}),
  };
}
