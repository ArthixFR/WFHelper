import fs from "node:fs";
import { withScope } from "./logger";
import { userDataPath } from "./userDataPath";
import { writeFileAtomicSync } from "./atomicFile";
import { normalizeErrorMessage } from "../config/shared/errors";
import { fetchWithTimeout } from "../config/shared/fetchWithTimeout";
import {
  parseArbyTiersScript,
  sanitizeArbiTierMap,
  type ArbiTierMap,
  type ArbiTiersPayload,
} from "../config/shared/arbiTiers";

const log = withScope("arbiTiers");

/** Tier list of the Arbitration Goons (arbi.guide), as browse.wf ships it. */
const ARBY_TIERS_URL = "https://browse.wf/supplemental-data/arbyTiers.js";
const FETCH_TIMEOUT_MS = 15_000;
/** The list changes a few times a year; a refresh every few hours is plenty. */
const REFRESH_INTERVAL_MS = 6 * 60 * 60_000;
/** A read refetches when the list is older than this, or never came. */
const STALE_AFTER_MS = 12 * 60 * 60_000;
/** A failed fetch is not retried by a read sooner than this. */
const RETRY_AFTER_MS = 5 * 60_000;
const FIRST_FETCH_DELAY_MS = 6_000;

let _tiers: ArbiTierMap | null = null;
let _fetchedAt: number | null = null;
let _lastAttemptAt = 0;
let _fetchInFlight: Promise<void> | null = null;
let _refreshTimer: ReturnType<typeof setInterval> | null = null;
let _firstFetchTimer: ReturnType<typeof setTimeout> | null = null;

function _cachePath(): string {
  return userDataPath("arbi-tiers-cache.json");
}

function _loadCache(): void {
  try {
    if (!fs.existsSync(_cachePath())) return;
    const raw = JSON.parse(fs.readFileSync(_cachePath(), "utf8")) as {
      fetchedAt?: unknown;
      tiers?: unknown;
    };
    const tiers = sanitizeArbiTierMap(raw.tiers);
    const fetchedAt = Number(raw.fetchedAt);
    if (!tiers || !Number.isFinite(fetchedAt)) return;
    _tiers = tiers;
    _fetchedAt = fetchedAt;
    log.info(`loaded ${Object.keys(tiers).length} cached node tiers`);
  } catch (err) {
    log.warn("failed to load tier cache:", normalizeErrorMessage(err));
  }
}

function _saveCache(): void {
  try {
    writeFileAtomicSync(_cachePath(), JSON.stringify({ fetchedAt: _fetchedAt, tiers: _tiers }));
  } catch (err) {
    log.warn("failed to save tier cache:", normalizeErrorMessage(err));
  }
}

async function _fetchTiers(): Promise<void> {
  if (_fetchInFlight) return _fetchInFlight;
  _lastAttemptAt = Date.now();
  _fetchInFlight = (async () => {
    try {
      const resp = await fetchWithTimeout(
        ARBY_TIERS_URL,
        FETCH_TIMEOUT_MS,
        {},
        new Error("timeout"),
      );
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const tiers = parseArbyTiersScript(await resp.text());
      if (Object.keys(tiers).length === 0) throw new Error("no valid tier entries");
      _tiers = tiers;
      _fetchedAt = Date.now();
      _saveCache();
      log.info(`fetched ${Object.keys(tiers).length} node tiers`);
    } catch (err) {
      // Keep serving the previous (possibly disk-cached) list.
      log.warn("tier fetch failed:", normalizeErrorMessage(err));
    } finally {
      _fetchInFlight = null;
    }
  })();
  return _fetchInFlight;
}

function _isStale(nowMs: number): boolean {
  if (nowMs - _lastAttemptAt < RETRY_AFTER_MS) return false;
  return _fetchedAt === null || nowMs - _fetchedAt > STALE_AFTER_MS;
}

/** The list as last known, without touching the network. */
export function getArbiTierMap(): ArbiTierMap | null {
  return _tiers;
}

/** The list, fetched first when it is missing or old. */
export async function getArbiTiersPayload(): Promise<ArbiTiersPayload> {
  if (_isStale(Date.now())) await _fetchTiers();
  return { tiers: _tiers, fetchedAt: _fetchedAt };
}

export function initArbiTiers(): void {
  _loadCache();

  // Delay the first fetch so app startup never waits on the network.
  _firstFetchTimer = setTimeout(() => {
    _firstFetchTimer = null;
    if (_isStale(Date.now())) void _fetchTiers();
  }, FIRST_FETCH_DELAY_MS);
  _firstFetchTimer.unref?.();

  _refreshTimer = setInterval(() => {
    void _fetchTiers();
  }, REFRESH_INTERVAL_MS);
  _refreshTimer.unref?.();
}

export function shutdownArbiTiers(): void {
  if (_refreshTimer) clearInterval(_refreshTimer);
  if (_firstFetchTimer) clearTimeout(_firstFetchTimer);
  _refreshTimer = null;
  _firstFetchTimer = null;
}

/** Test-only: reset module state between cases. */
export function _resetArbiTiersForTest(): void {
  shutdownArbiTiers();
  _tiers = null;
  _fetchedAt = null;
  _lastAttemptAt = 0;
  _fetchInFlight = null;
}
