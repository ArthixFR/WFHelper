import { toFiniteNumber } from "./numeric";
import { asRecord } from "./objectValidation";

// Natahgasa (Tau, Update 45) sells up to nine wares a week, each priced in two Tau
// resources. Neither the world state nor DE's export carries the live rotation, so
// the only source is the player-reported list on her wiki page.
export const NATAHGASA_LIMITS = {
  wares: 20,
  pricesPerWare: 4,
  nameLength: 60,
  maxCount: 10_000_000,
} as const;

/** Monday 00:00 UTC, the same edge as the weekly reset. */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MONDAY_EPOCH_MS = Date.UTC(1970, 0, 5);

export interface NatahgasaPrice {
  /** English resource name, as the wiki spells it. */
  currency: string;
  count: number;
}

export interface NatahgasaWare {
  /** The card caption, quantity prefix included ("5 X Vosfor Cache"). */
  name: string;
  /** The wiki page the card links to; the item's own name when the caption adds a quantity. */
  link: string;
  prices: NatahgasaPrice[];
}

export interface NatahgasaWaresDoc {
  generatedAt: number;
  /** When the listed wares last changed on the wiki; dates the list against the weekly reset. */
  listedSince: number;
  wares: NatahgasaWare[];
}

function parseName(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, NATAHGASA_LIMITS.nameLength) : "";
}

export function parseNatahgasaCount(value: unknown): number | null {
  const count = toFiniteNumber(typeof value === "string" ? value.replace(/[,\s]/g, "") : value);
  return count != null &&
    Number.isSafeInteger(count) &&
    count > 0 &&
    count <= NATAHGASA_LIMITS.maxCount
    ? count
    : null;
}

function parsePrices(value: unknown): NatahgasaPrice[] {
  if (!Array.isArray(value)) return [];
  const prices: NatahgasaPrice[] = [];
  for (const raw of value.slice(0, NATAHGASA_LIMITS.pricesPerWare)) {
    const row = asRecord(raw);
    const currency = parseName(row?.currency);
    const count = parseNatahgasaCount(row?.count);
    if (currency && count !== null) prices.push({ currency, count });
  }
  return prices;
}

/** Strict boundary parse: the worker payload and the stored copy are both untrusted. */
export function parseNatahgasaWaresDoc(value: unknown): NatahgasaWaresDoc | null {
  const doc = asRecord(value);
  if (!doc || !Array.isArray(doc.wares)) return null;
  const generatedAt = toFiniteNumber(doc.generatedAt);
  const listedSince = toFiniteNumber(doc.listedSince);
  if (generatedAt == null || generatedAt <= 0 || listedSince == null || listedSince <= 0) {
    return null;
  }
  const wares: NatahgasaWare[] = [];
  for (const raw of doc.wares.slice(0, NATAHGASA_LIMITS.wares)) {
    const row = asRecord(raw);
    const name = parseName(row?.name);
    if (!name) continue;
    wares.push({ name, link: parseName(row?.link) || name, prices: parsePrices(row?.prices) });
  }
  if (wares.length === 0) return null;
  return { generatedAt: Math.floor(generatedAt), listedSince: Math.floor(listedSince), wares };
}

/** Start of the weekly window that contains `nowMs`. */
export function natahgasaWeekStartMs(nowMs: number): number {
  return nowMs - ((((nowMs - MONDAY_EPOCH_MS) % WEEK_MS) + WEEK_MS) % WEEK_MS);
}

/** A list the wiki has not touched since the last reset is the previous week's. */
export function isNatahgasaListCurrent(doc: NatahgasaWaresDoc, nowMs: number): boolean {
  return doc.listedSince >= natahgasaWeekStartMs(nowMs);
}

// Wikitext side, shared by the worker mirror and the app's own fallback fetch.

/** Wiki API answer: current wikitext plus the revision timestamp that dates it. */
export const NATAHGASA_PAGE_API_URL =
  "https://wiki.warframe.com/api.php?action=query&prop=revisions&titles=Natahgasa&rvprop=content%7Ctimestamp&rvslots=main&format=json&formatversion=2";
export const NATAHGASA_MAX_PAGE_CHARS = 2 * 1024 * 1024;
/** She lists up to nine; fewer than three cards means the page changed shape. */
export const NATAHGASA_MIN_WARES = 3;
const MAX_TEMPLATE_CHARS = 2000;

export interface NatahgasaRevision {
  content: string;
  timestamp: number | null;
}

function cleanText(value: string): string {
  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/\{\{\s*[^{}|]*\|\s*([^{}|]*?)\s*(?:\|[^{}]*)?\}\}/g, "$1")
    .replace(/\{\{[^{}]*\}\}/g, " ")
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, "$1")
    .replace(/\[\[([^\]|]*)\]\]/g, (_match, target: string) =>
      target.split("#")[0].replace(/_/g, " "),
    )
    .replace(/'{2,}/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NATAHGASA_LIMITS.nameLength);
}

/** The wares sit in a collapsible box; older revisions used a plain `===Wares===` section. */
function waresSection(wikitext: string): string {
  const box = /\{\{\s*CustomCollapsible\s*\|\s*Wares\b/i.exec(wikitext);
  if (box) {
    const rest = wikitext.slice(box.index);
    const end = /\{\{\s*CustomCollapsible\/End\s*\}\}/i.exec(rest);
    return end ? rest.slice(0, end.index) : rest;
  }
  const heading = /^={2,4}\s*Wares\s*={2,4}\s*$/im.exec(wikitext);
  if (!heading) return wikitext;
  const rest = wikitext.slice(heading.index + heading[0].length);
  const next = /^={2,4}[^=].*={2,4}\s*$/m.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

/** Bodies of every `{{OfferingsBox|...}}`, nested templates and links included. */
function offeringsBoxes(section: string): string[] {
  const bodies: string[] = [];
  const opener = /\{\{\s*OfferingsBox\s*\|/gi;
  let match = opener.exec(section);
  while (match && bodies.length < NATAHGASA_LIMITS.wares * 2) {
    const start = match.index + match[0].length;
    let depth = 1;
    let index = start;
    while (index < section.length && depth > 0 && index - start < MAX_TEMPLATE_CHARS) {
      if (section.startsWith("{{", index)) {
        depth += 1;
        index += 2;
      } else if (section.startsWith("}}", index)) {
        depth -= 1;
        index += 2;
      } else {
        index += 1;
      }
    }
    if (depth === 0) bodies.push(section.slice(start, index - 2));
    opener.lastIndex = index;
    match = opener.exec(section);
  }
  return bodies;
}

/** Splits on the pipes that belong to the template, not to a link or a nested template. */
function templateParams(body: string): { positional: string[]; named: Map<string, string> } {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (let index = 0; index < body.length; index += 1) {
    const pair = body.slice(index, index + 2);
    if (pair === "{{" || pair === "[[") {
      depth += 1;
      current += pair;
      index += 1;
    } else if ((pair === "}}" || pair === "]]") && depth > 0) {
      depth -= 1;
      current += pair;
      index += 1;
    } else if (body[index] === "|" && depth === 0) {
      parts.push(current);
      current = "";
    } else {
      current += body[index];
    }
  }
  parts.push(current);

  const positional: string[] = [];
  const named = new Map<string, string>();
  for (const part of parts) {
    const assignment = /^\s*([A-Za-z][\w ]*?)\s*=([\s\S]*)$/.exec(part);
    if (assignment) named.set(assignment[1].toLowerCase(), assignment[2]);
    else positional.push(part);
  }
  return { positional, named };
}

/** `{{OfferingsBox|image|link|name|currency|cost|...|currency2=|cost2=}}`; Credits is the template default. */
function wareFromBox(body: string): NatahgasaWare | null {
  const { positional, named } = templateParams(body);
  const name = cleanText(positional[2] ?? "");
  if (!name) return null;
  const link = cleanText(positional[1] ?? "") || name;
  const prices: NatahgasaPrice[] = [];
  const first = parseNatahgasaCount(cleanText(positional[4] ?? ""));
  if (first !== null) {
    prices.push({ currency: cleanText(positional[3] ?? "") || "Credits", count: first });
  }
  for (let slot = 2; slot <= NATAHGASA_LIMITS.pricesPerWare; slot += 1) {
    const currency = cleanText(named.get(`currency${slot}`) ?? "");
    const count = parseNatahgasaCount(cleanText(named.get(`cost${slot}`) ?? ""));
    if (currency && count !== null) prices.push({ currency, count });
  }
  return { name, link, prices };
}

export function parseNatahgasaWares(wikitext: string): NatahgasaWare[] | null {
  const wares = offeringsBoxes(waresSection(wikitext))
    .map(wareFromBox)
    .filter((ware): ware is NatahgasaWare => ware !== null)
    .slice(0, NATAHGASA_LIMITS.wares);
  return wares.length >= NATAHGASA_MIN_WARES ? wares : null;
}

/** The newest revision out of a `prop=revisions` API answer; null for a missing page. */
export function natahgasaRevisionFrom(payload: unknown): NatahgasaRevision | null {
  const query = asRecord(asRecord(payload)?.query);
  const page = Array.isArray(query?.pages) ? asRecord(query.pages[0]) : null;
  const revision = Array.isArray(page?.revisions) ? asRecord(page.revisions[0]) : null;
  const main = asRecord(asRecord(revision?.slots)?.main);
  const content = main?.content;
  if (typeof content !== "string" || content.length > NATAHGASA_MAX_PAGE_CHARS) return null;
  const timestamp = typeof revision?.timestamp === "string" ? Date.parse(revision.timestamp) : NaN;
  return { content, timestamp: Number.isFinite(timestamp) ? timestamp : null };
}

/** Keeps the previous date while the wares are unchanged, so an unrelated page
 *  edit cannot make last week's list look current. */
export function nextNatahgasaListedSince(
  previous: NatahgasaWaresDoc | null,
  wares: NatahgasaWare[],
  revisionAt: number | null,
  nowMs: number,
): number {
  if (previous && JSON.stringify(previous.wares) === JSON.stringify(wares)) {
    return previous.listedSince;
  }
  return Math.min(revisionAt ?? nowMs, nowMs);
}
