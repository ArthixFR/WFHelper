/** Cache main-process WFM riven searches for ten minutes. */

import { withScope } from "./logger";
import type {
  WfmRawAuction,
  WfmAuctionSearchPayload,
  WfmAuctionCreatePayload,
  WfmAuctionUpdatePayload,
} from "./wfmTypes";
import { unwrapWfmResponse } from "./wfmTypes";
import * as wfmClient from "./wfmClient";

const log = withScope("wfmRivenSearch");

export interface WfmRivenListing {
  id: string;
  seller: string;
  sellerStatus: string | null;
  platinum: number;
  stats: { name: string; urlName: string; value: number; positive: boolean }[];
  rerolls: number;
  /** The rank the seller's values are read at; null when WFM leaves it out. */
  modRank: number | null;
  startingPrice: number | null;
  buyoutPrice: number | null;
  isDirectSell: boolean;
}

const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CACHE_ENTRIES = 50;

interface CacheEntry {
  listings: WfmRivenListing[];
  timestamp: number;
}

// Keyed by request path, so searches that share a page (the unfiltered cheapest
// 500 of a weapon) share the request too.
const _cache = new Map<string, CacheEntry>();

function pruneCache(): void {
  if (_cache.size <= MAX_CACHE_ENTRIES) return;
  // Remove oldest entries
  const entries = [..._cache.entries()].sort((a, b) => a[1].timestamp - b[1].timestamp);
  const removeCount = _cache.size - MAX_CACHE_ENTRIES;
  for (let i = 0; i < removeCount; i++) {
    _cache.delete(entries[i][0]);
  }
}

let _loggedWfmName = false;

function parseAuctions(auctions: WfmRawAuction[]): WfmRivenListing[] {
  const listings: WfmRivenListing[] = [];
  for (const a of auctions) {
    if (!a.item?.attributes) continue;
    if (!_loggedWfmName && a.item?.name) {
      log.info(`[WfmRivenSearch] WFM auction item.name format example: "${a.item.name}"`);
      _loggedWfmName = true;
    }

    const stats = a.item.attributes.map((attr) => ({
      name: String(attr.url_name || "")
        .replace(/_/g, " ")
        .replace(/\b\w/g, (c: string) => c.toUpperCase()),
      urlName: String(attr.url_name || ""),
      value: typeof attr.value === "number" ? attr.value : 0,
      positive: attr.positive !== false,
    }));

    listings.push({
      id: a.id || "",
      seller: a.owner?.ingame_name || "Unknown",
      sellerStatus: typeof a.owner?.status === "string" ? a.owner.status.toLowerCase() : null,
      platinum: a.buyout_price ?? a.starting_price ?? 0,
      stats,
      rerolls: a.item?.re_rolls ?? 0,
      modRank: typeof a.item?.mod_rank === "number" ? a.item.mod_rank : null,
      startingPrice: a.starting_price ?? null,
      buyoutPrice: a.buyout_price ?? null,
      isDirectSell: !!a.is_direct_sell,
    });
  }
  return listings;
}

// Riven mods only come in these three polarities.
const RIVEN_POLARITIES = ["madurai", "naramon", "vazarin"] as const;

/** The stat tail of a riven auction search query. Measured on rubico 2026-09-01:
 *  WFM honours only the FIRST of a repeated positive_stats/negative_stats key, so
 *  a comma list in one key is the AND the picked stats mean. */
export function rivenStatSearchParams(
  positiveStats: readonly string[],
  negativeStats: readonly string[],
): string {
  let params = "";
  if (positiveStats.length > 0) {
    params += `&positive_stats=${encodeURIComponent(positiveStats.join(","))}`;
  }
  if (negativeStats.length > 0) {
    params += `&negative_stats=${encodeURIComponent(negativeStats.join(","))}`;
  }
  return params;
}

// WFM answers at most 500 auctions per search; a page this full was cut short.
const CAPPED_PAGE_SIZE = 490;

async function fetchAuctionPage(path: string): Promise<WfmRivenListing[]> {
  const cached = _cache.get(path);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) return cached.listings;
  const payload = unwrapWfmResponse<WfmAuctionSearchPayload>(await wfmClient.request("GET", path));
  const listings = parseAuctions(payload?.auctions || []);
  _cache.set(path, { listings, timestamp: Date.now() });
  pruneCache();
  return listings;
}

/** Split capped large result sets by polarity and sort direction for full coverage.
 *  `focusPositiveStats` spends the second request of an unfiltered search that hit
 *  the cap on the auctions carrying those buffs, instead of on the dearest 500. */
export async function searchSimilarRivens(
  weaponSlug: string,
  opts?: {
    limit?: number;
    positiveStats?: string[];
    negativeStats?: string[];
    focusPositiveStats?: string[];
    fullCoverage?: boolean;
  },
): Promise<WfmRivenListing[]> {
  const limit = opts?.limit ?? 6;
  const posStats = opts?.positiveStats ?? [];
  const negStats = opts?.negativeStats ?? [];
  const focusStats = posStats.length === 0 ? (opts?.focusPositiveStats ?? []) : [];
  // Full coverage fans out into polarity x sort queries (up to 7 serialized WFM
  // requests); display callers only need the cheapest few hundred, so default off.
  const fullCoverage = opts?.fullCoverage === true;

  try {
    const statParams = rivenStatSearchParams(posStats, negStats);
    const basePath = `/auctions/search?type=riven&weapon_url_name=${encodeURIComponent(weaponSlug)}`;

    const seenIds = new Set<string>();
    const allListings: WfmRivenListing[] = [];

    const addListings = (listings: WfmRivenListing[]) => {
      for (const l of listings) {
        if (!seenIds.has(l.id)) {
          seenIds.add(l.id);
          allListings.push(l);
        }
      }
    };

    // First, try a quick price_asc to gauge result count.
    const quickListings = await fetchAuctionPage(`${basePath}${statParams}&sort_by=price_asc`);
    addListings(quickListings);
    const capped = quickListings.length >= CAPPED_PAGE_SIZE;

    if (fullCoverage && capped) {
      // Likely more than 500 total - split by polarity and sort for full coverage.
      for (const pol of RIVEN_POLARITIES) {
        for (const sort of ["price_asc", "price_desc"] as const) {
          addListings(
            await fetchAuctionPage(`${basePath}&polarity=${pol}${statParams}&sort_by=${sort}`),
          );
        }
      }
    } else if (capped && focusStats.length > 0) {
      // The cheapest 500 of a popular weapon are mostly other rolls; this page
      // holds every auction with the same buffs, whatever its curse.
      const focusParams = rivenStatSearchParams(focusStats, negStats);
      addListings(await fetchAuctionPage(`${basePath}${focusParams}&sort_by=price_asc`));
    } else if (quickListings.length > 0) {
      // Small pool - also fetch price_desc just in case (cheap, already under 500).
      addListings(await fetchAuctionPage(`${basePath}${statParams}&sort_by=price_desc`));
    }

    log.info(`[WfmRivenSearch] Found ${allListings.length} auctions for "${weaponSlug}"`);
    return allListings.slice(0, limit);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    log.warn(`[WfmRivenSearch] Search failed for "${weaponSlug}":`, msg);
    return [];
  }
}

interface CreateAuctionOpts {
  weaponSlug: string;
  rivenName: string;
  attributes: { url_name: string; value: number; positive: boolean }[];
  rerolls: number;
  masteryLevel: number;
  polarity: string;
  modRank: number;
  buyoutPrice: number | null;
  startingPrice: number;
  minReputation: number;
  isPrivate: boolean;
  description: string;
}

interface UpdateAuctionOpts {
  auctionId: string;
  buyoutPrice: number | null;
  startingPrice: number | null;
  minReputation: number;
  isPrivate?: boolean;
  description: string;
  visible?: boolean;
}

/** Create an authenticated WFM riven auction. */
export async function createRivenAuction(
  opts: CreateAuctionOpts,
): Promise<{ ok: boolean; auctionId?: string; error?: string }> {
  const body: Record<string, unknown> = {
    item: {
      type: "riven",
      name: opts.rivenName.toLowerCase(),
      weapon_url_name: opts.weaponSlug,
      attributes: opts.attributes,
      re_rolls: opts.rerolls,
      mastery_level: opts.masteryLevel,
      polarity: opts.polarity,
      mod_rank: opts.modRank,
    },
    starting_price: opts.startingPrice,
    minimal_reputation: opts.minReputation,
    private: opts.isPrivate,
  };

  // WFM requires the key to be present; explicit null means "no buyout".
  // Omitting it entirely fails with buyout_price: app.form.field_required.
  body.buyout_price = opts.buyoutPrice != null && opts.buyoutPrice > 0 ? opts.buyoutPrice : null;
  if (opts.description.trim()) {
    body.note = opts.description.trim();
  }

  try {
    log.info(
      `[WfmRivenSearch] Creating auction for "${opts.weaponSlug}" polarity=${opts.polarity} rank=${opts.modRank} attrs=${opts.attributes.length}`,
    );
    const data = await wfmClient.request("POST", "/auctions/create", { json: body });
    const payload = unwrapWfmResponse<WfmAuctionCreatePayload>(data);
    const auctionId = payload?.auction?.id;
    log.info(`[WfmRivenSearch] Created auction ${auctionId || "(no id)"} for "${opts.weaponSlug}"`);
    return { ok: true, auctionId: auctionId || undefined };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    log.warn(`[WfmRivenSearch] Create auction failed for "${opts.weaponSlug}":`, msg);
    log.warn(`[WfmRivenSearch] Request body:`, JSON.stringify(body));
    return { ok: false, error: msg };
  }
}

// WFM has no auction delete: its own remove button PUTs this close route, and
// v1 answers 405 to DELETE on /auctions/entry/{id}. A failure is reported as-is
// because a 404 means the auction is already gone or is not ours, and probing a
// second route would fire another account-mutating call for nothing.
export async function deleteRivenAuction(
  auctionId: string,
): Promise<{ ok: boolean; error?: string }> {
  const path = `/auctions/entry/${encodeURIComponent(auctionId)}/close`;
  log.info(`[WfmRivenSearch] Closing auction ${auctionId}`);
  try {
    await wfmClient.request("PUT", path);
    log.info(`[WfmRivenSearch] Closed auction ${auctionId}`);
    return { ok: true };
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : String(err);
    log.warn(`[WfmRivenSearch] PUT ${path} failed:`, error);
    return { ok: false, error };
  }
}

export async function updateRivenAuction(
  opts: UpdateAuctionOpts,
): Promise<{ ok: boolean; auctionId?: string; error?: string }> {
  const body: Record<string, unknown> = {
    minimal_reputation: opts.minReputation,
    // Hiding a listing is not the same as marking it private, so an explicit
    // visible wins over the private flag when the caller sets one.
    visible: opts.visible ?? opts.isPrivate !== true,
    note: opts.description.trim(),
  };

  // A direct sell has no opening bid. Sending the buyout in its place is what
  // WFM reads as converting the listing into a priced auction, so leave it out.
  if (opts.startingPrice != null) {
    body.starting_price = opts.startingPrice;
  }

  if (opts.buyoutPrice != null && opts.buyoutPrice > 0) {
    body.buyout_price = opts.buyoutPrice;
  } else {
    body.buyout_price = null;
  }

  try {
    log.info(`[WfmRivenSearch] Updating auction ${opts.auctionId}`);
    const data = await wfmClient.request(
      "PUT",
      `/auctions/entry/${encodeURIComponent(opts.auctionId)}`,
      { json: body },
    );
    const payload = unwrapWfmResponse<WfmAuctionUpdatePayload>(data);
    const auctionId = payload?.auction?.id || opts.auctionId;
    log.info(`[WfmRivenSearch] Updated auction ${auctionId}`);
    return { ok: true, auctionId };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    log.warn(`[WfmRivenSearch] Update auction failed for ${opts.auctionId}:`, msg);
    return { ok: false, error: msg };
  }
}
