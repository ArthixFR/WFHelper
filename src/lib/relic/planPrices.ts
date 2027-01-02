import { planPartKey } from "../../../config/shared/relicPlan.js";
import { getFullSetOverride } from "../inventory/fullSetOverrides.js";
import { getLookupByGameRef, getLookupByName } from "../inventoryMarket.js";
import { getCachedPriceState } from "../wfm/priceCache.js";
import type { PlanGoalView, PlanPartView } from "./relicPlan.js";
import type { WfmItemsLookup } from "../../types/ipc.js";

function setSlug(goal: Pick<PlanGoalView, "root" | "name">, lookup: WfmItemsLookup): string | null {
  const override = getFullSetOverride(goal.root)?.slug;
  if (override) return override;
  const byRef = getLookupByGameRef(goal.root, lookup)?.url_name;
  if (byRef?.endsWith("_set")) return byRef;
  return getLookupByName(`${goal.name} Set`, lookup)?.url_name ?? null;
}

function partSlug(part: PlanPartView, lookup: WfmItemsLookup): string | null {
  return part.reward.urlName ?? getLookupByName(part.reward.name, lookup)?.url_name ?? null;
}

function platinum(slug: string | null): number | null {
  const median = slug ? getCachedPriceState(slug)?.median : null;
  return typeof median === "number" && median > 0 ? median : null;
}

export function partPrice(part: PlanPartView, lookup: WfmItemsLookup): number | null {
  return platinum(partSlug(part, lookup));
}

interface GoalPrices {
  /** One whole set. */
  set: number | null;
  /** What is missing for every copy asked for, bought as parts or as sets, whichever is
   *  less; null while a part has no price. */
  rest: number | null;
}

export function goalPrices(goal: PlanGoalView, lookup: WfmItemsLookup): GoalPrices {
  const set = platinum(setSlug(goal, lookup));
  let rest: number | null = 0;
  for (const part of goal.parts) {
    if (part.missing <= 0) continue;
    const price = partPrice(part, lookup);
    rest = price === null || rest === null ? null : rest + price * part.missing;
  }
  if (rest !== null && set !== null) rest = Math.min(rest, set * goal.count);
  return { set, rest };
}

/** Slugs the goals need a price for and have none yet, each once. */
export function slugsWithoutPrice(
  goals: readonly PlanGoalView[],
  lookup: WfmItemsLookup,
): string[] {
  const slugs = new Set<string>();
  const seen = new Set<string>();
  const want = (slug: string | null): void => {
    if (slug && !getCachedPriceState(slug)) slugs.add(slug);
  };
  for (const goal of goals) {
    want(setSlug(goal, lookup));
    for (const part of goal.parts) {
      const key = planPartKey(part.uniqueName);
      if (part.missing <= 0 || seen.has(key)) continue;
      seen.add(key);
      want(partSlug(part, lookup));
    }
  }
  return [...slugs];
}
