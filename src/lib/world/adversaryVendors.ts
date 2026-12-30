import { fetchBackendRaw, isBackendLiteConfigured } from "../wfm/backendLite.js";
import { log } from "../log.js";
import { readStorage, writeStorage } from "../persistence.js";
import {
  parseAdversaryVendorsDoc,
  type AdversaryVendorItem,
  type AdversaryVendorsDoc,
} from "../../../config/shared/adversaryVendors.js";
import { toFiniteNumber } from "../../../config/shared/numeric.js";

const STORAGE_KEY = "wf_adversary_vendors_v1";
const FETCH_TIMEOUT_MS = 8000;
// The worker rebuilds at most hourly, so a copy younger than that is served without
// a request; anything older revalidates and falls back to what is stored.
const REVALIDATE_AFTER_MS = 60 * 60 * 1000;
const STORAGE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** Bonus tiers read the way the wiki colours them. */
const MID_BONUS = 30;
const HIGH_BONUS = 40;

interface StoredCopy {
  savedAt: number;
  etag: string | null;
  doc: AdversaryVendorsDoc;
}

let _memoryDoc: AdversaryVendorsDoc | null = null;
let _memoryAt = 0;
let _inFlight: Promise<AdversaryVendorsDoc | null> | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

/** Weapon names are matched case-insensitively; the wiki and the app spell their own. */
export function vendorBonusLookup(items: AdversaryVendorItem[]): Map<string, AdversaryVendorItem> {
  return new Map(items.map((item) => [item.name.toLowerCase(), item]));
}

export function bonusTier(bonus: number): "low" | "mid" | "high" {
  if (bonus >= HIGH_BONUS) return "high";
  return bonus >= MID_BONUS ? "mid" : "low";
}

function readStored(): StoredCopy | null {
  const raw = readStorage(STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const savedAt = toFiniteNumber(parsed.savedAt);
    if (savedAt == null || savedAt <= 0 || Date.now() - savedAt > STORAGE_MAX_AGE_MS) return null;
    const doc = parseAdversaryVendorsDoc(parsed.doc);
    if (!doc) return null;
    return { savedAt, etag: typeof parsed.etag === "string" ? parsed.etag : null, doc };
  } catch {
    return null;
  }
}

function writeStored(copy: StoredCopy): void {
  writeStorage(STORAGE_KEY, JSON.stringify(copy));
}

async function requestVendors(cached: StoredCopy | null): Promise<AdversaryVendorsDoc | null> {
  const headers: Record<string, string> = {};
  if (cached?.etag) headers["If-None-Match"] = cached.etag;

  const response = await fetchBackendRaw("/v1/adversary-vendors", {
    timeoutMs: FETCH_TIMEOUT_MS,
    headers,
  });
  if (!response) return cached?.doc ?? null;

  if (response.status === 304) {
    if (!cached) return null;
    writeStored({ ...cached, savedAt: Date.now() });
    return cached.doc;
  }

  const doc = parseAdversaryVendorsDoc(await response.json());
  if (!doc) return cached?.doc ?? null;

  writeStored({ savedAt: Date.now(), etag: response.headers.get("etag"), doc });
  return doc;
}

/**
 * Wiki-sourced elements and bonus percentages, or null when the backend has none.
 * Asked for again after an hour; the stored copy answers a failed request.
 */
export async function loadAdversaryVendors(): Promise<AdversaryVendorsDoc | null> {
  if (_memoryDoc && Date.now() - _memoryAt < REVALIDATE_AFTER_MS) return _memoryDoc;
  if (_inFlight) return _inFlight;
  if (!isBackendLiteConfigured()) return null;

  _inFlight = (async () => {
    const cached = readStored();
    if (cached && Date.now() - cached.savedAt < REVALIDATE_AFTER_MS) return cached.doc;
    try {
      return await requestVendors(cached);
    } catch (e) {
      log.warn("[AdversaryVendors] load failed:", e);
      return cached?.doc ?? null;
    }
  })()
    .then((doc) => {
      _memoryDoc = doc;
      _memoryAt = Date.now();
      return doc;
    })
    .finally(() => {
      _inFlight = null;
    });

  return _inFlight;
}

export function resetAdversaryVendorsCacheForTest(): void {
  _memoryDoc = null;
  _memoryAt = 0;
  _inFlight = null;
}
