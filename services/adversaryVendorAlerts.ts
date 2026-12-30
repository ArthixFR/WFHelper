import fs from "node:fs";
import { app } from "electron";
import { withScope } from "./logger";
import { userDataPath } from "./userDataPath";
import { writeFileAtomicSync } from "./atomicFile";
import type { AdversaryAlerts } from "../config/runtime/overlaySettings";
import { fusedValence, ownedValenceByName } from "../config/shared/adversaryValence";
import {
  offerUse,
  parseAdversaryVendorsDoc,
  vendorOffers,
  type AdversaryOffer,
  type AdversaryVendorsDoc,
} from "../config/shared/adversaryVendors";
import { backendClientHeader, BACKEND_URL } from "../config/shared/backendConfig";
import { normalizeErrorMessage } from "../config/shared/errors";
import { withAbortTimeout } from "../config/shared/fetchWithTimeout";
import { toFiniteNumber } from "../config/shared/numeric";
import { asRecord } from "../config/shared/objectValidation";
import { vendorRotationStartMs, type VendorRotation } from "../config/shared/vendorRotation";

const log = withScope("adversaryVendorAlerts");

const STATE_FILE = "adversary-vendor-alerts.json";
// A spoofed browser user agent is answered with a 403 challenge page; this one passes.
const WIKI_USER_AGENT = "WFHelper/1.0 (+https://wfhelper.com)";
const WIKI_REVISIONS_URL =
  "https://wiki.warframe.com/api.php?action=query&prop=revisions&titles=Coda_Weapons%7CTenet_Weapons&rvprop=timestamp&format=json&formatversion=2";
const WIKI_TITLES: Record<VendorRotation, string> = {
  coda: "Coda Weapons",
  tenet: "Tenet Weapons",
};
const VENDOR_NAMES: Record<VendorRotation, string> = { coda: "Eleanor", tenet: "Ergo Glast" };
const VENDORS: readonly VendorRotation[] = ["tenet", "coda"];

const FETCH_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_CHARS = 256 * 1024;
const CHECK_INTERVAL_MS = 30 * 60_000;
const START_DELAY_MS = 60_000;
/** Lets a burst of inventory reads or setting clicks end in a single check. */
const SOON_DELAY_MS = 5_000;
/** Neither source is asked again sooner than this, whatever triggers a check. */
const REFETCH_AFTER_MS = 10 * 60_000;
/** Players fill the wiki table row by row, so an edit this recent may be half done. */
const WIKI_SETTLE_MS = 30 * 60_000;
const MAX_LISTED = 4;

interface VendorState {
  /** Start of the rotation this entry is about. */
  rotation: number;
  /** The options it was checked with; other options mean another look. */
  options: string;
  notified: string[];
}

interface AlertDeps {
  settings: () => AdversaryAlerts;
  inventory: () => Record<string, unknown> | null;
  itemName: (itemType: string) => string | null | undefined;
  /** False while no channel could carry the alert, which keeps it for later. */
  deliverable: () => boolean;
  notify: (title: string, body: string) => void;
}

let _deps: AlertDeps | null = null;
let _interval: NodeJS.Timeout | null = null;
let _soon: NodeJS.Timeout | null = null;
let _running = false;
let _state: Partial<Record<VendorRotation, VendorState>> | null = null;
let _wiki: { at: number; edits: Partial<Record<VendorRotation, number>> } | null = null;
let _doc: { at: number; doc: AdversaryVendorsDoc | null } | null = null;

function loadState(): Partial<Record<VendorRotation, VendorState>> {
  if (_state) return _state;
  _state = {};
  try {
    const file = userDataPath(STATE_FILE);
    if (!fs.existsSync(file)) return _state;
    const raw = asRecord(JSON.parse(fs.readFileSync(file, "utf8")));
    for (const vendor of VENDORS) {
      const row = asRecord(raw?.[vendor]);
      const rotation = toFiniteNumber(row?.rotation);
      if (!row || rotation == null) continue;
      _state[vendor] = {
        rotation,
        options: typeof row.options === "string" ? row.options : "",
        notified: Array.isArray(row.notified)
          ? row.notified.filter((name): name is string => typeof name === "string")
          : [],
      };
    }
  } catch (err) {
    log.warn("could not read the alert state:", normalizeErrorMessage(err));
  }
  return _state;
}

function saveState(): void {
  try {
    writeFileAtomicSync(userDataPath(STATE_FILE), JSON.stringify(_state));
  } catch (err) {
    log.warn("could not save the alert state:", normalizeErrorMessage(err));
  }
}

async function fetchJson(url: string, headers: Record<string, string>): Promise<unknown> {
  return withAbortTimeout(FETCH_TIMEOUT_MS, async (signal) => {
    const response = await fetch(url, {
      headers: { accept: "application/json", ...headers },
      signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (text.length > MAX_RESPONSE_CHARS) throw new Error("too large");
    return JSON.parse(text);
  });
}

/** When each vendor's wiki page was last edited. */
async function wikiEdits(): Promise<Partial<Record<VendorRotation, number>>> {
  if (_wiki && Date.now() - _wiki.at < REFETCH_AFTER_MS) return _wiki.edits;
  const edits: Partial<Record<VendorRotation, number>> = {};
  _wiki = { at: Date.now(), edits };
  try {
    const payload = await fetchJson(WIKI_REVISIONS_URL, { "user-agent": WIKI_USER_AGENT });
    const pages = asRecord(asRecord(payload)?.query)?.pages;
    for (const raw of Array.isArray(pages) ? pages : []) {
      const page = asRecord(raw);
      const vendor = VENDORS.find((key) => WIKI_TITLES[key] === page?.title);
      const revision = Array.isArray(page?.revisions) ? asRecord(page.revisions[0]) : null;
      const at = typeof revision?.timestamp === "string" ? Date.parse(revision.timestamp) : NaN;
      if (vendor && Number.isFinite(at)) edits[vendor] = at;
    }
  } catch (err) {
    log.warn("wiki read failed:", normalizeErrorMessage(err));
  }
  return edits;
}

async function vendorsDoc(): Promise<AdversaryVendorsDoc | null> {
  if (_doc && Date.now() - _doc.at < REFETCH_AFTER_MS) return _doc.doc;
  const entry: { at: number; doc: AdversaryVendorsDoc | null } = { at: Date.now(), doc: null };
  _doc = entry;
  const base = (process.env.VITE_WFM_BACKEND_URL || BACKEND_URL || "").trim().replace(/\/+$/, "");
  if (!base) return null;
  try {
    entry.doc = parseAdversaryVendorsDoc(
      await fetchJson(`${base}/v1/adversary-vendors`, backendClientHeader(app.getVersion())),
    );
  } catch (err) {
    log.warn("vendor read failed:", normalizeErrorMessage(err));
  }
  return entry.doc;
}

function optionsKey(settings: AdversaryAlerts): string {
  return `fusion=${settings.fusion},unowned=${settings.unowned}`;
}

function isPending(vendor: VendorRotation, settings: AdversaryAlerts, now: number): boolean {
  if (!settings[vendor]) return false;
  const seen = loadState()[vendor];
  return (
    seen?.rotation !== vendorRotationStartMs(vendor, now) || seen.options !== optionsKey(settings)
  );
}

/** A table edited since the rotation, some time ago, so it holds the new rolls. */
function isTableReady(vendor: VendorRotation, editedAt: number | undefined, now: number): boolean {
  if (editedAt === undefined || editedAt < vendorRotationStartMs(vendor, now)) return false;
  return now - editedAt >= WIKI_SETTLE_MS;
}

function describeOffer(
  offer: AdversaryOffer,
  owned: ReadonlyMap<string, number | null>,
  settings: AdversaryAlerts,
): string | null {
  const key = offer.name.toLowerCase();
  const mine = owned.get(key) ?? null;
  // Owned, but its bonus could not be read: nothing to compare the offer with.
  if (mine === null && owned.has(key)) return null;
  const use = offerUse(mine, offer.bonus);
  const label = `${offer.name} ${offer.bonus}% ${offer.element}`;
  if (use === "better") return `${label} (yours ${mine}%)`;
  if (use === "unowned" && settings.unowned) return `${label} (not owned)`;
  if (use === "fusion" && settings.fusion && mine !== null) {
    return `${label} (fuse ${mine}% to ${fusedValence(mine)}%)`;
  }
  return null;
}

function reportVendor(
  deps: AlertDeps,
  vendor: VendorRotation,
  offers: readonly AdversaryOffer[],
  inventory: Record<string, unknown>,
  settings: AdversaryAlerts,
  now: number,
): void {
  const rotation = vendorRotationStartMs(vendor, now);
  const state = loadState();
  const previous = state[vendor];
  const notified = new Set(previous?.rotation === rotation ? previous.notified : []);
  const owned = ownedValenceByName(inventory, deps.itemName);
  const lines: string[] = [];
  for (const offer of offers) {
    if (notified.has(offer.name)) continue;
    const line = describeOffer(offer, owned, settings);
    if (!line) continue;
    lines.push(line);
    notified.add(offer.name);
  }
  state[vendor] = { rotation, options: optionsKey(settings), notified: [...notified] };
  saveState();
  log.info(`${VENDOR_NAMES[vendor]}: ${lines.length} of ${offers.length} offers worth buying`);
  if (lines.length === 0) return;
  // English on purpose: the body is kept in the notification history, which a
  // language switch must not rewrite.
  const more = lines.length > MAX_LISTED ? `, +${lines.length - MAX_LISTED} more` : "";
  deps.notify(
    `${VENDOR_NAMES[vendor]}: valence bonus worth buying`,
    `${lines.slice(0, MAX_LISTED).join(", ")}${more}`,
  );
}

/** Looks once per rotation, as soon as players have reported the new rolls. */
async function check(): Promise<void> {
  const deps = _deps;
  if (!deps || _running) return;
  const settings = deps.settings();
  if (!settings.enabled) return;
  const pending = VENDORS.filter((vendor) => isPending(vendor, settings, Date.now()));
  if (pending.length === 0 || !deps.inventory() || !deps.deliverable()) return;

  _running = true;
  try {
    const edits = await wikiEdits();
    const ready = pending.filter((vendor) => isTableReady(vendor, edits[vendor], Date.now()));
    if (ready.length === 0) return;
    const doc = await vendorsDoc();
    const now = Date.now();
    const inventory = deps.inventory();
    // The switches can change while the requests are out, so they are read again.
    const current = deps.settings();
    if (!doc || !inventory || !current.enabled) return;
    for (const vendor of ready) {
      if (!isPending(vendor, current, now)) continue;
      // The mirror rebuilds hourly, so it can still trail the edit that made this ready.
      if (doc.generatedAt < (edits[vendor] ?? Infinity)) continue;
      const offers = vendorOffers(doc, vendor, now);
      if (offers.length > 0) reportVendor(deps, vendor, offers, inventory, current, now);
    }
  } finally {
    _running = false;
  }
}

function runCheck(): void {
  void check().catch((err: unknown) => log.error("check failed:", normalizeErrorMessage(err)));
}

function schedule(delayMs: number): void {
  if (_soon) clearTimeout(_soon);
  _soon = setTimeout(() => {
    _soon = null;
    runCheck();
  }, delayMs);
}

/** For a change that can make an alert due: new settings or a new inventory read. */
export function checkAdversaryVendorsSoon(): void {
  if (_deps?.settings().enabled) schedule(SOON_DELAY_MS);
}

export function initAdversaryVendorAlerts(deps: AlertDeps): void {
  stopAdversaryVendorAlerts();
  _deps = deps;
  schedule(START_DELAY_MS);
  _interval = setInterval(runCheck, CHECK_INTERVAL_MS);
}

export function stopAdversaryVendorAlerts(): void {
  if (_interval) clearInterval(_interval);
  if (_soon) clearTimeout(_soon);
  _interval = null;
  _soon = null;
  _deps = null;
}

/** Test-only: reset module state between cases. */
export function _resetAdversaryVendorAlertsForTest(): void {
  stopAdversaryVendorAlerts();
  _running = false;
  _state = null;
  _wiki = null;
  _doc = null;
}
