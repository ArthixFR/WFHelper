import { fusedValence, MAX_VALENCE } from "./adversaryValence";
import { toFiniteNumber } from "./numeric";
import { asRecord } from "./objectValidation";
import { codaBatchAt, vendorRotationStartMs, type VendorRotation } from "./vendorRotation";

const MAX_ITEMS = 20;
const MAX_NAME_LENGTH = 60;
const MAX_BONUS = 100;

// Adversary valence bonuses only ever carry one of these; anything else means the
// wiki table changed shape and the row is dropped rather than rendered.
const ELEMENTS = [
  "Impact",
  "Puncture",
  "Slash",
  "Heat",
  "Cold",
  "Electricity",
  "Toxin",
  "Blast",
  "Corrosive",
  "Gas",
  "Magnetic",
  "Radiation",
  "Viral",
];

export interface AdversaryVendorItem {
  name: string;
  element: string;
  bonus: number;
}

interface VendorBatch {
  batch: "A" | "B";
  items: AdversaryVendorItem[];
}

export interface AdversaryVendorsDoc {
  generatedAt: number;
  coda: VendorBatch;
  /** The batch Eleanor rotates to next; used when our clock disagrees with the edge. */
  codaNext?: VendorBatch;
  tenet: AdversaryVendorItem[];
}

/** One weapon on sale right now. */
export interface AdversaryOffer extends AdversaryVendorItem {
  vendor: VendorRotation;
}

function canonicalElement(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const needle = value.trim().toLowerCase();
  return ELEMENTS.find((element) => element.toLowerCase() === needle) ?? null;
}

function parseItems(value: unknown): AdversaryVendorItem[] {
  if (!Array.isArray(value)) return [];
  const items: AdversaryVendorItem[] = [];
  for (const raw of value.slice(0, MAX_ITEMS)) {
    const row = asRecord(raw);
    if (!row) continue;
    const name = typeof row.name === "string" ? row.name.trim() : "";
    const element = canonicalElement(row.element);
    const bonus = toFiniteNumber(row.bonus);
    if (!name || name.length > MAX_NAME_LENGTH || !element) continue;
    if (bonus == null || bonus < 0 || bonus > MAX_BONUS) continue;
    items.push({ name, element, bonus: Math.round(bonus * 10) / 10 });
  }
  return items;
}

function parseBatch(value: unknown): VendorBatch | null {
  const row = asRecord(value);
  const batch = row?.batch === "A" || row?.batch === "B" ? row.batch : null;
  if (!row || !batch) return null;
  const items = parseItems(row.items);
  return items.length > 0 ? { batch, items } : null;
}

/** Strict boundary parse: the worker response and the stored copy are both untrusted. */
export function parseAdversaryVendorsDoc(raw: unknown): AdversaryVendorsDoc | null {
  const value = asRecord(raw);
  const generatedAt = toFiniteNumber(value?.generatedAt);
  if (!value || generatedAt == null || generatedAt <= 0) return null;

  const coda = parseBatch(value.coda);
  // The worker wraps the rows in { items }; the stored copy keeps the parsed array.
  const tenet = parseItems(asRecord(value.tenet)?.items ?? value.tenet);
  if (!coda && tenet.length === 0) return null;

  const codaNext = parseBatch(value.codaNext);
  return {
    generatedAt: Math.floor(generatedAt),
    coda: coda ?? { batch: "A", items: [] },
    ...(codaNext ? { codaNext } : {}),
    tenet,
  };
}

/**
 * Eleanor's batch is computed locally, so a doc served from a stale edge cache can
 * name the other one; the batch that matches wins and a mismatch shows no bonuses.
 */
export function codaItemsForBatch(
  doc: AdversaryVendorsDoc | null,
  batch: "A" | "B",
): AdversaryVendorItem[] {
  if (!doc) return [];
  if (doc.coda.batch === batch) return doc.coda.items;
  return doc.codaNext?.batch === batch ? doc.codaNext.items : [];
}

/** What one vendor sells now, empty while the doc predates their last rotation. */
export function vendorOffers(
  doc: AdversaryVendorsDoc | null,
  vendor: VendorRotation,
  nowMs: number,
): AdversaryOffer[] {
  if (!doc || doc.generatedAt < vendorRotationStartMs(vendor, nowMs)) return [];
  const items = vendor === "coda" ? codaItemsForBatch(doc, codaBatchAt(nowMs)) : doc.tenet;
  return items.map((item) => ({ ...item, vendor }));
}

/** Why an offer is worth buying: a higher roll, fusion fodder, or a new weapon. */
export type OfferUse = "better" | "fusion" | "unowned";

/** `owned` is the best bonus owned, null for a weapon that is not owned. */
export function offerUse(owned: number | null, offered: number): OfferUse | null {
  if (owned === null) return "unowned";
  if (offered > owned) return "better";
  return owned < MAX_VALENCE && fusedValence(owned) > owned ? "fusion" : null;
}
