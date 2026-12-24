// DE ships a name dictionary per client language, so localized item names need no
// human translation. English stays canonical everywhere inside main: it is the
// join key for warframe.market, OCR matching and every by-name lookup we own.

import fs from "node:fs";
import path from "node:path";

import { sanitizeDisplayName } from "../config/shared/displayName";
import { normalizeErrorMessage } from "../config/shared/errors";
import { withScope } from "./logger";

const log = withScope("gameLocale");

export const GAME_LOCALES = [
  "en",
  "de",
  "es",
  "fr",
  "it",
  "ja",
  "ko",
  "pl",
  "pt",
  "ru",
  "tc",
  "th",
  "tr",
  "uk",
  "zh",
] as const;

type GameLocale = (typeof GAME_LOCALES)[number];

export const DEFAULT_GAME_LOCALE: GameLocale = "en";

type NameMap = Readonly<Record<string, string>>;

const EMPTY: NameMap = Object.freeze({});

let activeLocale: GameLocale = DEFAULT_GAME_LOCALE;
let activeNames: NameMap = EMPTY;
// Counted once per change: isLocalizingNames runs for every name a list shows.
let activeNameCount = 0;
const cache = new Map<GameLocale, NameMap>();

export function isGameLocale(value: unknown): value is GameLocale {
  return typeof value === "string" && (GAME_LOCALES as readonly string[]).includes(value);
}

// Read from disk rather than importing: resolveJsonModule would hand tsc fifteen
// 7500-key literal types to infer, and the build slows to a crawl.
function candidateFiles(code: GameLocale): string[] {
  const parts = ["src", "data", "itemNames", `${code}.json`];
  return [
    path.resolve(__dirname, "..", ...parts),
    path.resolve(__dirname, "..", "..", ...parts),
    path.resolve(process.cwd(), ...parts),
  ];
}

// DE prefixes some localized names with an icon marker ("<SHARD_YELLOW_SIMPLE>
// Fragment d'Archonte Ambre", "<ARCHWING> Onorix") that the game renders as a glyph.
function stripLeadingMarkers(names: NameMap): NameMap {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(names)) {
    out[key] = typeof value === "string" ? sanitizeDisplayName(value) : value;
  }
  return out;
}

function loadNames(code: GameLocale): NameMap {
  // English names travel with the items, so the active locale never needs the table.
  return code === DEFAULT_GAME_LOCALE ? EMPTY : readNameTable(code);
}

function readNameTable(code: GameLocale): NameMap {
  const cached = cache.get(code);
  if (cached) return cached;
  for (const file of candidateFiles(code)) {
    try {
      if (!fs.existsSync(file)) continue;
      const parsed = stripLeadingMarkers(JSON.parse(fs.readFileSync(file, "utf-8")) as NameMap);
      log.info(`${code}: ${Object.keys(parsed).length} names loaded`);
      cache.set(code, parsed);
      return parsed;
    } catch (err) {
      log.warn(`${code}: failed to read ${file}: ${normalizeErrorMessage(err)}`);
    }
  }
  log.warn(`${code}: no name table found, falling back to English`);
  cache.set(code, EMPTY);
  return EMPTY;
}

type LocaleListener = (locale: GameLocale) => void;
const listeners = new Set<LocaleListener>();

/** Called after every actual change, so caches built from the names can rebuild. */
export function onGameLocaleChange(listener: LocaleListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Returns the newly active locale, or null when nothing changed. */
export function setGameLocale(code: unknown): GameLocale | null {
  const next = isGameLocale(code) ? code : DEFAULT_GAME_LOCALE;
  if (next === activeLocale) return null;
  activeLocale = next;
  activeNames = loadNames(next);
  activeNameCount = Object.keys(activeNames).length;
  for (const listener of listeners) {
    try {
      listener(next);
    } catch (err) {
      log.warn(`locale listener failed: ${normalizeErrorMessage(err)}`);
    }
  }
  return next;
}

// Windows.Media.Ocr language tags. The client text is read with the engine for
// its own language: the English one misreads the accented letters.
const OCR_LANGUAGE_TAGS: Readonly<Record<GameLocale, string>> = Object.freeze({
  en: "en-US",
  de: "de-DE",
  es: "es-ES",
  fr: "fr-FR",
  it: "it-IT",
  ja: "ja-JP",
  ko: "ko-KR",
  pl: "pl-PL",
  pt: "pt-BR",
  ru: "ru-RU",
  tc: "zh-Hant-TW",
  th: "th-TH",
  tr: "tr-TR",
  uk: "uk-UA",
  zh: "zh-Hans-CN",
});

/** OCR language for the active game locale; null means the engine default (English). */
export function getOcrLanguageTag(): string | null {
  return activeLocale === DEFAULT_GAME_LOCALE ? null : OCR_LANGUAGE_TAGS[activeLocale];
}

/**
 * Localized name for a `/Lotus/Language/...` key, or the English fallback.
 * A locale may be partial, so every hole resolves to English.
 */
export function localizeName(nameKey: string | null | undefined, fallback: string): string {
  if (!nameKey) return fallback;
  return activeNames[nameKey] || fallback;
}

function foldName(name: string): string {
  return name.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
}

const englishByLocalized = new Map<GameLocale, Map<string, string[]>>();

/** English names behind a name as `code`'s client prints it, whatever locale is
 *  active. Usually one; a few names stand for two items, and an unknown name or
 *  one DE left in English gives none. */
export function englishNamesFor(code: GameLocale, localized: string): readonly string[] {
  let index = englishByLocalized.get(code);
  if (!index) {
    index = new Map();
    const english = readNameTable(DEFAULT_GAME_LOCALE);
    for (const [key, value] of Object.entries(loadNames(code))) {
      const name = english[key];
      if (!name) continue;
      const folded = foldName(value);
      const known = index.get(folded);
      if (!known) index.set(folded, [name]);
      else if (!known.some((other) => foldName(other) === foldName(name))) known.push(name);
    }
    englishByLocalized.set(code, index);
  }
  return index.get(foldName(localized)) ?? [];
}

/** Active game language code, for callers that pick a whole DE dictionary. */
export function getGameLocale(): string {
  return activeLocale;
}

/** True while the active locale can actually change a name. */
export function isLocalizingNames(): boolean {
  return activeLocale !== DEFAULT_GAME_LOCALE && activeNameCount > 0;
}
