// A locked riven trait keeps its exact value through a cycle, so the stats two
// consecutive cards share to the decimal are the ones held by a lock (a splice
// is held the same way). A fresh roll matching to the decimal is rare.

/** One stat as the overlay reads and grades it. */
export interface CardStat {
  name: string;
  positive: boolean;
  value: number | null;
  multiplier?: boolean;
}

/** A riven holds at most one manual lock and one splice. */
const MAX_HELD = 2;
const SAME_VALUE = 1e-6;

/** Names of the stats the new card kept from the one it was rolled from. */
export function heldStats(before: readonly CardStat[], after: readonly CardStat[]): string[] {
  const held = after.filter((stat) =>
    before.some(
      (old) =>
        old.name === stat.name &&
        old.positive === stat.positive &&
        Boolean(old.multiplier) === Boolean(stat.multiplier) &&
        typeof old.value === "number" &&
        typeof stat.value === "number" &&
        Math.abs(old.value - stat.value) < SAME_VALUE,
    ),
  );
  // Every stat kept, or more than locks allow, is the old card read twice.
  if (held.length > MAX_HELD || held.length >= after.length) return [];
  return held.map((stat) => stat.name);
}
