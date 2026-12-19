import { fetchBackendRaw, isBackendLiteConfigured } from "../wfm/backendLite.js";
import { invoke } from "../ipc.js";
import { itemLabel } from "../itemLabel.js";
import { log } from "../log.js";
import { readStorage, writeStorage } from "../persistence.js";
import {
  parseNatahgasaWaresDoc,
  type NatahgasaWare,
  type NatahgasaWaresDoc,
} from "../../../config/shared/natahgasaWares.js";
import { asRecord } from "../../../config/shared/objectValidation.js";
import { toFiniteNumber } from "../../../config/shared/numeric.js";
import type { ItemDbEntry } from "../../types/inventory.js";

const STORAGE_KEY = "wf_natahgasa_wares_v1";
const FETCH_TIMEOUT_MS = 8000;
// Matches the worker rebuild interval. The stock turns over weekly, so unlike the
// once-per-session vendor tables the memory copy expires too.
const REVALIDATE_AFTER_MS = 60 * 60 * 1000;
// Long enough to show last week's list, flagged as such, when the backend is down.
const STORAGE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
/** "5 X Vosfor Cache", "5 X 20000 Kuva": the leading count the wiki writes before a name. */
const QUANTITY_PREFIX = /^\s*\d[\d,]*\s*[x×]\s+/i;

interface StoredCopy {
  savedAt: number;
  etag: string | null;
  doc: NatahgasaWaresDoc;
}

export interface NatahgasaPriceView {
  currency: string;
  /** Resource name in the game language, the wiki's English when the catalog lacks it. */
  label: string;
  count: number;
  imageUrl: string | null;
}

export interface NatahgasaWareView {
  key: string;
  /** The wiki caption, kept for search. */
  name: string;
  label: string;
  uniqueName: string | null;
  imageUrl: string | null;
  prices: NatahgasaPriceView[];
}

let _memory: { doc: NatahgasaWaresDoc | null; loadedAt: number } | null = null;
let _inFlight: Promise<NatahgasaWaresDoc | null> | null = null;

function lookup(
  candidates: string[],
  db: Record<string, ItemDbEntry>,
  index: Map<string, string>,
): { uniqueName: string; entry: ItemDbEntry } | null {
  for (const candidate of candidates) {
    const uniqueName = index.get(candidate.trim().toLowerCase());
    const entry = uniqueName ? db[uniqueName] : undefined;
    if (uniqueName && entry) return { uniqueName, entry };
  }
  return null;
}

/** Swaps the English item name at the end of the caption for the localized one,
 *  keeping any quantity the wiki wrote before it. */
function wareLabel(caption: string, entry: ItemDbEntry): string {
  const english = entry.name ?? "";
  const localized = itemLabel(entry);
  if (!english || !caption.toLowerCase().endsWith(english.toLowerCase())) return caption;
  const prefix = caption
    .slice(0, caption.length - english.length)
    .replace(/(\d)\s*[x×]\s+/gi, "$1 × ");
  return `${prefix}${localized}`;
}

/** Wiki names to catalog entries: the caption, the caption without its count, then the linked page. */
export function resolveNatahgasaWares(
  wares: NatahgasaWare[],
  db: Record<string, ItemDbEntry>,
  index: Map<string, string>,
): NatahgasaWareView[] {
  return wares.map((ware, position) => {
    const found = lookup([ware.name, ware.name.replace(QUANTITY_PREFIX, ""), ware.link], db, index);
    return {
      key: `${position}:${ware.name}`,
      name: ware.name,
      label: found ? wareLabel(ware.name, found.entry) : ware.name,
      uniqueName: found?.uniqueName ?? null,
      imageUrl: found?.entry.imageUrl ?? null,
      prices: ware.prices.map((price) => {
        const currency = lookup([price.currency], db, index);
        return {
          currency: price.currency,
          label: currency ? itemLabel(currency.entry) : price.currency,
          count: price.count,
          imageUrl: currency?.entry.imageUrl ?? null,
        };
      }),
    };
  });
}

function readStored(): StoredCopy | null {
  const raw = readStorage(STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = asRecord(JSON.parse(raw));
    if (!parsed) return null;
    const savedAt = toFiniteNumber(parsed.savedAt);
    if (savedAt == null || savedAt <= 0 || Date.now() - savedAt > STORAGE_MAX_AGE_MS) return null;
    const doc = parseNatahgasaWaresDoc(parsed.doc);
    if (!doc) return null;
    return { savedAt, etag: typeof parsed.etag === "string" ? parsed.etag : null, doc };
  } catch {
    return null;
  }
}

/** The backend mirror's answer, or null when it has none (route absent, down, invalid). */
async function requestBackend(cached: StoredCopy | null): Promise<NatahgasaWaresDoc | null> {
  if (!isBackendLiteConfigured()) return null;
  const headers: Record<string, string> = {};
  if (cached?.etag) headers["If-None-Match"] = cached.etag;

  const response = await fetchBackendRaw("/v1/natahgasa-wares", {
    timeoutMs: FETCH_TIMEOUT_MS,
    headers,
  });
  if (!response) return null;

  if (response.status === 304) {
    if (!cached) return null;
    writeStorage(STORAGE_KEY, JSON.stringify({ ...cached, savedAt: Date.now() }));
    return cached.doc;
  }

  const doc = parseNatahgasaWaresDoc(await response.json());
  if (!doc) return null;

  writeStorage(
    STORAGE_KEY,
    JSON.stringify({ savedAt: Date.now(), etag: response.headers.get("etag"), doc }),
  );
  return doc;
}

/** The main process reads the wiki itself, at most hourly, with its own disk cache. */
async function requestWiki(): Promise<NatahgasaWaresDoc | null> {
  const doc = parseNatahgasaWaresDoc(await invoke("getNatahgasaWares"));
  if (doc) writeStorage(STORAGE_KEY, JSON.stringify({ savedAt: Date.now(), etag: null, doc }));
  return doc;
}

/** Natahgasa's wiki-listed wares: the backend mirror first, then the app's own wiki
 *  read. Cheap to call often: an answer younger than an hour is reused, and the
 *  stored copy covers a failed request. */
export async function loadNatahgasaWares(): Promise<NatahgasaWaresDoc | null> {
  if (_memory && Date.now() - _memory.loadedAt < REVALIDATE_AFTER_MS) return _memory.doc;
  if (_inFlight) return _inFlight;

  _inFlight = (async () => {
    const cached = readStored();
    if (cached && Date.now() - cached.savedAt < REVALIDATE_AFTER_MS) return cached.doc;
    for (const source of [() => requestBackend(cached), requestWiki]) {
      try {
        const doc = await source();
        if (doc) return doc;
      } catch (e) {
        log.warn("[NatahgasaWares] load failed:", e);
      }
    }
    return cached?.doc ?? null;
  })()
    .then((doc) => {
      _memory = { doc, loadedAt: Date.now() };
      return doc;
    })
    .finally(() => {
      _inFlight = null;
    });

  return _inFlight;
}

export function resetNatahgasaWaresCacheForTest(): void {
  _memory = null;
  _inFlight = null;
}
