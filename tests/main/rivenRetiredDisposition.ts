// Hotfix 44.1.3 (2026-10-22) retired riven dispositions: every weapon now rolls
// at 1.2, and the game rescaled each existing riven by 1.2 / its old disposition.
// Cards read before it are rescaled the same way, so they grade as they did.

export const RETIRED_DISPOSITION = 1.2;

interface CardStat {
  positive: boolean;
  value: number | null;
  multiplier?: boolean;
}

/** One stat value as the game rescaled it, unrounded so the card grades exactly as
 *  before; an x-multiplier scales its distance from x1. */
export function rescaledValue(stat: CardStat, oldDisposition: number): number | null {
  if (stat.value === null) return null;
  const factor = RETIRED_DISPOSITION / oldDisposition;
  if (!stat.multiplier) return stat.value * factor;
  return stat.positive ? 1 + (stat.value - 1) * factor : 1 - (1 - stat.value) * factor;
}

/** A card read before the hotfix, as the same riven reads after it. */
export function rescaledCard<T extends CardStat>(card: readonly T[], oldDisposition: number): T[] {
  return card.map((stat) => ({ ...stat, value: rescaledValue(stat, oldDisposition) }) as T);
}
