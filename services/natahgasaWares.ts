import fs from "node:fs";
import { withScope } from "./logger";
import { userDataPath } from "./userDataPath";
import { writeFileAtomicSync } from "./atomicFile";
import { normalizeErrorMessage } from "../config/shared/errors";
import { withAbortTimeout } from "../config/shared/fetchWithTimeout";
import { toFiniteNumber } from "../config/shared/numeric";
import {
  NATAHGASA_MAX_PAGE_CHARS,
  NATAHGASA_PAGE_API_URL,
  natahgasaRevisionFrom,
  nextNatahgasaListedSince,
  parseNatahgasaWares,
  parseNatahgasaWaresDoc,
  type NatahgasaWaresDoc,
} from "../config/shared/natahgasaWares";

const log = withScope("natahgasaWares");

// Reads the wiki straight from the app, for when the backend mirror has nothing.
// A spoofed browser user agent is answered with a 403 challenge page; this one passes.
const WIKI_USER_AGENT = "WFHelper/1.0 (+https://wfhelper.com)";
const FETCH_TIMEOUT_MS = 10_000;
/** The same pace as the backend mirror: one wiki read an hour at most. */
const REFRESH_AFTER_MS = 60 * 60_000;
/** A failed read is not retried sooner than this. */
const RETRY_AFTER_MS = 5 * 60_000;

let _doc: NatahgasaWaresDoc | null = null;
let _cacheLoaded = false;
let _lastAttemptAt = 0;
let _inFlight: Promise<void> | null = null;

function _cachePath(): string {
  return userDataPath("natahgasa-wares-cache.json");
}

function _loadCache(): void {
  _cacheLoaded = true;
  try {
    if (!fs.existsSync(_cachePath())) return;
    _doc = parseNatahgasaWaresDoc(JSON.parse(fs.readFileSync(_cachePath(), "utf8")));
  } catch (err) {
    log.warn("failed to load wares cache:", normalizeErrorMessage(err));
  }
}

function _saveCache(): void {
  try {
    writeFileAtomicSync(_cachePath(), JSON.stringify(_doc));
  } catch (err) {
    log.warn("failed to save wares cache:", normalizeErrorMessage(err));
  }
}

async function _readWiki(): Promise<void> {
  const now = Date.now();
  _lastAttemptAt = now;
  try {
    const text = await withAbortTimeout(FETCH_TIMEOUT_MS, async (signal) => {
      const resp = await fetch(NATAHGASA_PAGE_API_URL, {
        headers: { "user-agent": WIKI_USER_AGENT, accept: "application/json" },
        signal,
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const declared = toFiniteNumber(resp.headers.get("content-length"));
      if (declared != null && declared > NATAHGASA_MAX_PAGE_CHARS) throw new Error("too large");
      return resp.text();
    });
    if (text.length > NATAHGASA_MAX_PAGE_CHARS) throw new Error("too large");
    const revision = natahgasaRevisionFrom(JSON.parse(text));
    const wares = revision ? parseNatahgasaWares(revision.content) : null;
    if (!revision || !wares) throw new Error("wares not found on the page");
    _doc = {
      generatedAt: now,
      listedSince: nextNatahgasaListedSince(_doc, wares, revision.timestamp, now),
      wares,
    };
    _saveCache();
    log.info(`read ${wares.length} wares from the wiki`);
  } catch (err) {
    // Keep serving the previous (possibly disk-cached) list.
    log.warn("wiki read failed:", normalizeErrorMessage(err));
  }
}

/** The wiki-listed wares, read again when the copy is over an hour old. */
export async function getNatahgasaWares(): Promise<NatahgasaWaresDoc | null> {
  if (!_cacheLoaded) _loadCache();
  const now = Date.now();
  const fresh = _doc !== null && now - _doc.generatedAt < REFRESH_AFTER_MS;
  if (!fresh && now - _lastAttemptAt >= RETRY_AFTER_MS) {
    _inFlight ??= _readWiki().finally(() => {
      _inFlight = null;
    });
  }
  if (_inFlight) await _inFlight;
  return _doc;
}

/** Test-only: reset module state between cases. */
export function _resetNatahgasaWaresForTest(): void {
  _doc = null;
  _cacheLoaded = false;
  _lastAttemptAt = 0;
  _inFlight = null;
}
