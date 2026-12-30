import { masteryRankToXp, masteryXpToRank } from "../../config/shared/masteryXp.js";
import type { MasteryRoadmap, MasteryRoadmapRecommendation } from "./masteryRoadmap.js";

export type RoadmapCategory = "easy" | "relics" | "platinum";

/** What pays for a stretch of the bar: XP the account holds, or a roadmap category. */
export type RankSource = "banked" | RoadmapCategory;

interface RankSegment {
  source: RankSource;
  xp: number;
  /** Percent of the bar. */
  start: number;
  width: number;
}

export interface CrossedRank {
  rank: number;
  thresholdXp: number;
  /** Percent of the bar. */
  position: number;
  source: RankSource;
}

interface RankBar {
  currentRank: number;
  /** Highest rank the banked XP allows, tests included. */
  bankedRank: number;
  /** Highest rank reached once every gain is counted. */
  reachedRank: number;
  totalXp: number;
  gainedXp: number;
  xpToNext: number;
  segments: RankSegment[];
  crossed: CrossedRank[];
}

interface RankMark extends CrossedRank {
  /** Pixels from the left edge of the bar. */
  center: number;
  /** Pixels between the mark's center and the rank it points at. */
  tipOffset: number;
}

const MARK_GAP_PX = 6;

/**
 * The bar runs from the current rank to the first rank still out of reach, so it
 * rescales with the gains. Null without a usable XP total: a total below the
 * current rank means the reconstruction missed some, and nothing can be placed.
 */
export function buildRankBar(
  currentRank: number | null | undefined,
  totalXp: number | null | undefined,
  gains: ReadonlyArray<{ category: RoadmapCategory; xp: number }>,
): RankBar | null {
  if (currentRank == null || totalXp == null || !Number.isFinite(totalXp)) return null;
  const startXp = masteryRankToXp(currentRank);
  if (totalXp < startXp) return null;

  const counted = gains.filter((gain) => Number.isFinite(gain.xp) && gain.xp > 0);
  const gainedXp = counted.reduce((sum, gain) => sum + gain.xp, 0);
  const projectedXp = totalXp + gainedXp;
  const bankedRank = Math.max(currentRank, masteryXpToRank(totalXp));
  const reachedRank = Math.max(currentRank, masteryXpToRank(projectedXp));
  const endXp = masteryRankToXp(reachedRank + 1);
  const percent = (xp: number): number => ((xp - startXp) / (endXp - startXp)) * 100;

  const segments: RankSegment[] = [
    { source: "banked", xp: totalXp, start: 0, width: percent(totalXp) },
  ];
  const reach: Array<{ source: RankSource; untilXp: number }> = [
    { source: "banked", untilXp: totalXp },
  ];
  let fromXp = totalXp;
  for (const gain of counted) {
    const untilXp = fromXp + gain.xp;
    segments.push({
      source: gain.category,
      xp: gain.xp,
      start: percent(fromXp),
      width: percent(untilXp) - percent(fromXp),
    });
    reach.push({ source: gain.category, untilXp });
    fromXp = untilXp;
  }

  const crossed: CrossedRank[] = [];
  for (let rank = currentRank + 1; rank <= reachedRank; rank++) {
    const thresholdXp = masteryRankToXp(rank);
    const source = reach.find((entry) => entry.untilXp >= thresholdXp)?.source ?? "banked";
    crossed.push({ rank, thresholdXp, position: percent(thresholdXp), source });
  }

  return {
    currentRank,
    bankedRank,
    reachedRank,
    totalXp,
    gainedXp,
    xpToNext: endXp - projectedXp,
    segments,
    crossed,
  };
}

function lastPerSource(crossed: readonly CrossedRank[]): CrossedRank[] {
  return crossed.filter((entry, index) => crossed[index + 1]?.source !== entry.source);
}

/**
 * Ranks that get a label above the bar. Every projected rank keeps its own while
 * they fit; past that, one per source, naming the highest rank it reaches. Banked
 * ranks always share one, because a single pending test holds them all back.
 */
export function placeRankMarks(
  crossed: readonly CrossedRank[],
  barWidth: number,
  markWidths: Partial<Record<RankSource, number>>,
): RankMark[] {
  if (barWidth <= 0 || crossed.some((entry) => !markWidths[entry.source])) return [];
  const half = (entry: CrossedRank): number => (markWidths[entry.source] ?? 0) / 2;
  const place = (entry: CrossedRank): RankMark => {
    const tip = (entry.position / 100) * barWidth;
    const center = Math.max(half(entry), Math.min(barWidth - half(entry), tip));
    return { ...entry, center, tipOffset: tip - center };
  };
  const clashIndex = (marks: readonly RankMark[]): number =>
    marks.findIndex((mark, index) => {
      const previous = marks[index - 1];
      return (
        previous !== undefined &&
        mark.center - previous.center < half(mark) + half(previous) + MARK_GAP_PX
      );
    });

  const banked = crossed.filter((entry) => entry.source === "banked").slice(-1);
  const projected = crossed.filter((entry) => entry.source !== "banked");
  let marks = [...banked, ...projected].map(place);
  if (clashIndex(marks) > 0) marks = [...banked, ...lastPerSource(projected)].map(place);
  for (let clash = clashIndex(marks); clash > 0; clash = clashIndex(marks)) {
    marks.splice(clash - 1, 1);
  }
  return marks;
}

function sumXp(items: readonly MasteryRoadmapRecommendation[]): number {
  return items.reduce((sum, item) => sum + item.masteryXpRemaining, 0);
}

/** XP per category, and how much of the platinum list the relic list also holds:
 *  one item can be in both, and mastering it pays only once. */
export function roadmapCategoryXp(
  roadmap: MasteryRoadmap,
): Record<RoadmapCategory | "relicsAndPlatinum", number> {
  const keyOf = (item: MasteryRoadmapRecommendation) => item.uniqueName || item.internalName;
  const fromRelics = new Set(roadmap.relics.map(keyOf));
  return {
    easy: sumXp(roadmap.easy),
    relics: sumXp(roadmap.relics),
    platinum: sumXp(roadmap.platinum),
    relicsAndPlatinum: sumXp(roadmap.platinum.filter((item) => fromRelics.has(keyOf(item)))),
  };
}
