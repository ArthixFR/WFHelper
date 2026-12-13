import {
  rankSimilarListings,
  rivenBuffUrlNames,
  type SimilarRivenSource,
} from "../../config/shared/rivenSimilarListings";
import type { RivenSimilarRollWeight } from "../../config/runtime/overlaySettings";
import type { WfmRivenListing } from "../../services/wfmRivenSearch";
import { MAX_RIVEN_MOD_RANK } from "../../services/rivenGrading";
import * as rivenData from "../../services/rivenData";
import type { RivenStat } from "./rivenScanText";

/** A listing as the riven panel shows it, scored against that panel's roll. */
interface RankedSimilarListing extends WfmRivenListing {
  matchPct: number;
  exactMatch: boolean;
  /** Indices into `stats` that the panel's roll shares on the same side. */
  matchedStats: number[];
}

export interface SimilarListingsPayload {
  left: RankedSimilarListing[];
  right: RankedSimilarListing[];
}

// The reroll card shows a riven at rank 8, as the grading assumes, and a riven
// scales linearly with (rank + 1); a multiplier scales its distance from x1.
function scaledToRank(value: number, rank: number, multiplier: boolean): number {
  const share = (rank + 1) / (MAX_RIVEN_MOD_RANK + 1);
  return multiplier ? 1 + (value - 1) * share : value * share;
}

/** The scanned card in the shape the app's similar-riven ranker reads. */
function scannedRivenSource(stats: readonly RivenStat[]): SimilarRivenSource {
  return {
    maxRank: MAX_RIVEN_MOD_RANK,
    stats: stats.map((stat) => {
      const value = stat.value ?? 0;
      const multiplier = stat.multiplier === true;
      return {
        tag: rivenData.statNameToTag(stat.name) ?? "",
        name: stat.name,
        positive: stat.positive,
        multiplier,
        displayValue: value,
        maxRankValue: value,
        rankValues: Array.from({ length: MAX_RIVEN_MOD_RANK + 1 }, (_, rank) =>
          scaledToRank(value, rank, multiplier),
        ),
      };
    }),
  };
}

/** The buffs' WFM url_names, for the search that narrows on them. */
export function scannedBuffUrlNames(stats: readonly RivenStat[]): string[] {
  return rivenBuffUrlNames(scannedRivenSource(stats));
}

/** The closest `count` listings, plus the closest direct sales after them, so a
 *  panel that hides bidding auctions still has `count` to show. */
export function rankSimilarForPanel(
  stats: readonly RivenStat[],
  listings: readonly WfmRivenListing[],
  opts: { rollWeight: RivenSimilarRollWeight; minPct: number; count: number },
): RankedSimilarListing[] {
  if (stats.length === 0 || listings.length === 0) return [];
  const ranked = rankSimilarListings(scannedRivenSource(stats), listings, opts);
  const pool: RankedSimilarListing[] = [];
  let direct = 0;
  for (const [index, { listing, match }] of ranked.entries()) {
    const isDirect = listing.isDirectSell !== false;
    if (index >= opts.count && (!isDirect || direct >= opts.count)) continue;
    if (isDirect) direct++;
    pool.push({
      ...listing,
      matchPct: match.pct,
      exactMatch: match.exact,
      matchedStats: [...match.matchedStats],
    });
    if (pool.length >= opts.count && direct >= opts.count) break;
  }
  return pool;
}
