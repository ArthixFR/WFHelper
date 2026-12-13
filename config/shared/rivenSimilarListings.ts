import type { RivenSimilarRollWeight as RivenRollWeight } from "../runtime/overlaySettings";
import type { DecodedRivenStat } from "./rivenTypes";
import { tagToWfmUrlName } from "./wfmRivenVocabulary";

// How much of a shared stat's credit depends on the two rolls being close. The
// rest is earned by the stat being there at all, on the same side.
const ROLL_SHARE: Record<RivenRollWeight, number> = { presence: 0, moderate: 0.4, strong: 0.7 };

// Buffs carry what a riven is worth; the curse only separates otherwise equal rolls.
const BUFF_WEIGHT = 0.8;
const CURSE_WEIGHT = 0.2;
// Two rolls of one stat on one weapon differ by up to ~20% at the same buff and
// curse count; a different count moves the value by about as much again.
const ROLL_TOLERANCE = 0.4;

type MatchStat = Pick<
  DecodedRivenStat,
  "tag" | "name" | "positive" | "displayValue" | "maxRankValue" | "rankValues" | "multiplier"
>;

export interface SimilarRivenSource {
  stats: readonly MatchStat[];
  maxRank: number;
}

export interface SimilarListingStat {
  name: string;
  value: number;
  positive: boolean;
  urlName?: string;
}

export interface SimilarListingInput {
  stats: readonly SimilarListingStat[];
  modRank?: number | null;
  platinum: number;
  buyoutPrice: number | null;
  startingPrice: number | null;
}

export type CurseMatch = "same" | "different" | "none" | "oneSided";

export interface RivenListingMatch {
  pct: number;
  /** Same buffs and same curse, whatever the values. */
  exact: boolean;
  /** Indices into the listing's stats that match one of the riven's stats on the same side. */
  matchedStats: Set<number>;
  buffsMatched: number;
  /** The larger buff count of the two, which is what the buff score divides by. */
  buffsTotal: number;
  curse: CurseMatch;
}

// parseAuctions title-cases the url_name, so lower-casing and re-joining on
// underscores gives the url_name back when a listing does not carry it.
function slugOf(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, "_");
}

function rivenStatKey(stat: MatchStat): string {
  return tagToWfmUrlName(stat.tag) ?? slugOf(stat.name);
}

function valueAtRank(stat: MatchStat, rank: number | null, maxRank: number): number {
  if (rank == null) return stat.displayValue;
  const clamped = Math.min(Math.max(0, Math.round(rank)), maxRank);
  return (
    stat.rankValues?.[clamped] ?? (clamped === maxRank ? stat.maxRankValue : stat.displayValue)
  );
}

// Faction damage is a multiplier on both sides (x1.10 buff, x0.95 curse).
function magnitude(value: number, multiplier: boolean): number {
  return Math.abs(multiplier ? value - 1 : value);
}

export function rollCloseness(a: number, b: number): number {
  const high = Math.max(a, b);
  if (!(high > 0)) return 1;
  return Math.min(1, Math.max(0, 1 - Math.abs(a - b) / high / ROLL_TOLERANCE));
}

export function scoreRivenListing(
  riven: SimilarRivenSource,
  listing: SimilarListingInput,
  rollWeight: RivenRollWeight = "moderate",
): RivenListingMatch {
  const rollShare = ROLL_SHARE[rollWeight] ?? ROLL_SHARE.moderate;
  const listingStats = Array.isArray(listing.stats) ? listing.stats : [];
  const listingKeys = listingStats.map((stat) => stat.urlName || slugOf(String(stat.name ?? "")));
  const used = new Set<number>();
  const rank = typeof listing.modRank === "number" ? listing.modRank : null;

  const sideScore = (positive: boolean) => {
    const mine = riven.stats.filter((stat) => stat.positive === positive);
    const theirs = listingStats.filter((stat) => (stat.positive !== false) === positive).length;
    let credit = 0;
    let matched = 0;
    for (const stat of mine) {
      const key = rivenStatKey(stat);
      const index = listingStats.findIndex(
        (other, i) =>
          !used.has(i) && listingKeys[i] === key && (other.positive !== false) === positive,
      );
      if (index < 0) continue;
      used.add(index);
      matched++;
      const closeness = rollCloseness(
        magnitude(valueAtRank(stat, rank, riven.maxRank), stat.multiplier),
        magnitude(Number(listingStats[index].value) || 0, stat.multiplier),
      );
      credit += 1 - rollShare + rollShare * closeness;
    }
    return { mine: mine.length, theirs, matched, credit };
  };

  const buffs = sideScore(true);
  const curses = sideScore(false);

  const buffsTotal = Math.max(buffs.mine, buffs.theirs);
  const buffScore = buffsTotal === 0 ? 1 : buffs.credit / buffsTotal;

  let curse: CurseMatch;
  let curseScore: number;
  if (curses.mine === 0 && curses.theirs === 0) {
    curse = "none";
    curseScore = 1;
  } else if (curses.mine === 0 || curses.theirs === 0) {
    curse = "oneSided";
    curseScore = 0.5;
  } else {
    curse = curses.matched > 0 ? "same" : "different";
    curseScore = curses.credit / Math.max(curses.mine, curses.theirs);
  }

  const exact =
    buffs.matched === buffs.mine &&
    buffs.matched === buffs.theirs &&
    curses.matched === curses.mine &&
    curses.matched === curses.theirs;

  return {
    pct: Math.round((BUFF_WEIGHT * buffScore + CURSE_WEIGHT * curseScore) * 100),
    exact,
    matchedStats: used,
    buffsMatched: buffs.matched,
    buffsTotal,
    curse,
  };
}

function listingPrice(listing: SimilarListingInput): number {
  return listing.buyoutPrice ?? listing.startingPrice ?? listing.platinum;
}

/** Exact matches first whatever their score, then the rest from the closest down,
 *  cheapest first on a tie; partial matches under `minPct` are dropped. */
export function rankSimilarListings<T extends SimilarListingInput>(
  riven: SimilarRivenSource,
  listings: readonly T[],
  opts: { rollWeight?: RivenRollWeight; minPct?: number } = {},
): { listing: T; match: RivenListingMatch }[] {
  const minPct = opts.minPct ?? 50;
  return listings
    .map((listing) => ({ listing, match: scoreRivenListing(riven, listing, opts.rollWeight) }))
    .filter(({ match }) => match.exact || match.pct >= minPct)
    .sort(
      (a, b) =>
        Number(b.match.exact) - Number(a.match.exact) ||
        b.match.pct - a.match.pct ||
        listingPrice(a.listing) - listingPrice(b.listing),
    );
}

/** The WFM url_names of the riven's buffs, for the search that narrows on them. */
export function rivenBuffUrlNames(riven: SimilarRivenSource): string[] {
  const names = riven.stats
    .filter((stat) => stat.positive)
    .map((stat) => tagToWfmUrlName(stat.tag))
    .filter((name): name is string => !!name);
  return [...new Set(names)];
}
