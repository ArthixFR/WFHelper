import { describe, expect, it } from "vitest";

import { parseRivenGoodRollCsv } from "../../config/shared/rivenGoodRolls";

const HEADER = "WEAPON,POSITIVE STATS:,,,,NEGATIVE STATS:,,,Notes:";

describe("parseRivenGoodRollCsv", () => {
  // The sheet writes these in mixed case ("WeakDMG", 168 cells on 2026-11-25);
  // a lookup that upper-cases the cell must still find them.
  it("reads the mixed-case Update 44 abbreviations", () => {
    const csv = `${HEADER}\naeolak,CD/MS/CC WeakDMG/MagReload,,,,RECOIL/ZOOM,,,`;
    const [entry] = parseRivenGoodRollCsv(csv, "primary");
    expect(entry.goodAttrs[0].optional).toEqual(
      expect.arrayContaining(["WeaponWeakpointDamage", "WeaponMagazineReloadHolstered"]),
    );
    expect(entry.acceptedBadAttrs).toContain("WeaponRecoilReductionMod");
  });
});
