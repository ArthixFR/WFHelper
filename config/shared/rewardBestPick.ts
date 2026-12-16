/**
 * How the relic reward card crowns its best reward: the first enabled criterion decides,
 * each later one only breaks a tie left by those before it, and a full tie keeps the
 * leftmost card.
 */
export const REWARD_BEST_PICK_CRITERIA = [
  "partPrice",
  "setPrice",
  "missingPart",
  "unmastered",
  "ducats",
] as const;
export type RewardBestPickCriterion = (typeof REWARD_BEST_PICK_CRITERIA)[number];
export interface RewardBestPickRule {
  criterion: RewardBestPickCriterion;
  enabled: boolean;
}

/** The part's own price alone, as the card always picked before the order was a setting. */
export const DEFAULT_REWARD_BEST_PICK: readonly RewardBestPickRule[] = Object.freeze(
  REWARD_BEST_PICK_CRITERIA.map((criterion) =>
    Object.freeze({ criterion, enabled: criterion === "partPrice" }),
  ),
);

function isCriterion(value: unknown): value is RewardBestPickCriterion {
  return (
    typeof value === "string" && (REWARD_BEST_PICK_CRITERIA as readonly string[]).includes(value)
  );
}

/**
 * Every criterion once, in the saved order, with the ones the save lacks appended switched
 * off. At least one stays on, so the card always has a way to pick.
 */
export function normalizeRewardBestPick(value: unknown): RewardBestPickRule[] {
  const rules: RewardBestPickRule[] = [];
  const seen = new Set<RewardBestPickCriterion>();
  for (const entry of Array.isArray(value) ? value : []) {
    const criterion: unknown = entry && typeof entry === "object" ? entry.criterion : undefined;
    if (!isCriterion(criterion) || seen.has(criterion)) continue;
    seen.add(criterion);
    rules.push({ criterion, enabled: entry.enabled === true });
  }
  if (!rules.length) return DEFAULT_REWARD_BEST_PICK.map((rule) => ({ ...rule }));
  for (const criterion of REWARD_BEST_PICK_CRITERIA) {
    if (!seen.has(criterion)) rules.push({ criterion, enabled: false });
  }
  if (!rules.some((rule) => rule.enabled)) {
    const fallback = rules.find((rule) => rule.criterion === "partPrice") ?? rules[0];
    fallback.enabled = true;
  }
  return rules;
}
