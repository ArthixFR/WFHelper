import { masteryXpToRank } from "../../config/shared/masteryXp.js";
import type { Translator } from "./i18n.js";

/** What claiming the finished Foundry items would bring, or null when nothing is
 *  ready. Measured against banked XP, so a pending test is not credited twice. */
export function foundryMasteryNote(
  t: Translator,
  currentRank: number | null | undefined,
  totalXp: number | null | undefined,
  readyXp: number,
  locale: string,
): string | null {
  if (currentRank == null || totalXp == null || !Number.isFinite(totalXp)) return null;
  if (!Number.isFinite(readyXp) || readyXp <= 0) return null;

  const bankedRank = Math.max(currentRank, masteryXpToRank(totalXp));
  const projectedRank = masteryXpToRank(totalXp + readyXp);
  const xp = readyXp.toLocaleString(locale);
  return projectedRank > bankedRank
    ? t("mastery.projection.foundryRaises", { rank: projectedRank, xp })
    : t("mastery.projection.readyInFoundry", { xp });
}
