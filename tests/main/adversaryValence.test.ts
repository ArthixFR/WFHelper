import { describe, expect, it } from "vitest";

import {
  adversaryFaction,
  fusedValence,
  fusionsToMax,
  ownedValenceByName,
  parseValence,
} from "../../config/shared/adversaryValence";
import {
  offerUse,
  parseAdversaryVendorsDoc,
  vendorOffers,
} from "../../config/shared/adversaryVendors";
import { vendorRotationStartMs } from "../../config/shared/vendorRotation";

function row(tag: string, value: unknown, itemType = "x"): Record<string, unknown> {
  return {
    ItemType: itemType,
    UpgradeFingerprint: JSON.stringify({ compat: "x", buffs: [{ Tag: tag, Value: value }] }),
  };
}

describe("parseValence", () => {
  it("reads the percentages the game shows", () => {
    // Both confirmed in game on 2026-12-30.
    expect(parseValence(row("InnateMagDamage", 652783104))).toEqual({
      element: "Magnetic",
      bonus: 46.3,
    });
    expect(parseValence(row("InnateHeatDamage", 788835968))).toEqual({
      element: "Heat",
      bonus: 50.7,
    });
  });

  it("covers both ends of the range", () => {
    expect(parseValence(row("InnateFreezeDamage", 0))).toEqual({ element: "Cold", bonus: 25 });
    expect(parseValence(row("InnateToxinDamage", 1073741823))?.bonus).toBe(60);
    // Fused weapons are saved a hair under the maximum.
    expect(parseValence(row("InnateRadDamage", 1073741760))?.bonus).toBe(60);
  });

  it("gives null for a riven, a plain weapon and broken data", () => {
    expect(parseValence(row("WeaponCritChanceMod", 5))).toBeNull();
    expect(parseValence({ ItemType: "x" })).toBeNull();
    expect(parseValence({ UpgradeFingerprint: "{" })).toBeNull();
    expect(parseValence({ UpgradeFingerprint: '{"buffs":3}' })).toBeNull();
    expect(parseValence(row("InnateHeatDamage", "lots"))).toBeNull();
    expect(parseValence(null)).toBeNull();
  });
});

describe("valence fusion", () => {
  it("multiplies by 1.1, rounds down and snaps to the cap from 58%", () => {
    expect(fusedValence(52)).toBe(57.2);
    expect(fusedValence(46.3)).toBe(50.9);
    expect(fusedValence(52.7)).toBe(57.9);
    expect(fusedValence(52.8)).toBe(60);
    expect(fusedValence(60)).toBe(60);
  });

  it("counts the fusions left", () => {
    expect(fusionsToMax(60)).toBe(0);
    expect(fusionsToMax(52.8)).toBe(1);
    expect(fusionsToMax(46.3)).toBe(3);
    expect(fusionsToMax(25)).toBe(9);
    expect(fusionsToMax(0)).toBe(0);
  });
});

describe("adversaryFaction", () => {
  it("knows the three families by name", () => {
    expect(adversaryFaction("Kuva Bramma")).toBe("kuva");
    expect(adversaryFaction("Tenet Envoy")).toBe("tenet");
    expect(adversaryFaction("Dual Coda Torxica")).toBe("coda");
    expect(adversaryFaction("Kuva")).toBeNull();
    expect(adversaryFaction("Nukor")).toBeNull();
    expect(adversaryFaction(undefined)).toBeNull();
  });
});

describe("ownedValenceByName", () => {
  it("keeps the best copy and marks an unreadable one", () => {
    const names: Record<string, string> = { a: "Kuva Nukor", b: "Tenet Livia", c: "Braton" };
    const owned = ownedValenceByName(
      {
        Pistols: [
          row("InnateHeatDamage", 0, "a"),
          row("InnateMagDamage", 652783104, "a"),
          { ItemType: "a" },
        ],
        Melee: [{ ItemType: "b" }],
        LongGuns: [{ ItemType: "c" }, null],
      },
      (itemType) => names[itemType],
    );
    expect([...owned]).toEqual([
      ["kuva nukor", 46.3],
      ["tenet livia", null],
    ]);
  });
});

describe("vendor offers", () => {
  const CODA_START = Date.parse("2026-12-30T00:00:00Z");
  const TENET_START = Date.parse("2026-12-29T00:00:00Z");
  const NOW = Date.parse("2026-12-30T14:00:00Z");
  const payload = (generatedAt: number): unknown => ({
    generatedAt,
    coda: { batch: "A", items: [{ name: "Coda Hema", element: "Radiation", bonus: 42.2 }] },
    codaNext: { batch: "B", items: [{ name: "Coda Tysis", element: "Radiation", bonus: 42.8 }] },
    tenet: { items: [{ name: "Tenet Livia", element: "Radiation", bonus: 36.4 }] },
  });

  it("places both rotations where the wiki's players see them turn", () => {
    expect(vendorRotationStartMs("coda", NOW)).toBe(CODA_START);
    expect(vendorRotationStartMs("tenet", NOW)).toBe(TENET_START);
    expect(vendorRotationStartMs("coda", CODA_START)).toBe(CODA_START);
  });

  it("sells the batch of the day", () => {
    const doc = parseAdversaryVendorsDoc(payload(NOW));
    expect(vendorOffers(doc, "coda", NOW).map((offer) => offer.name)).toEqual(["Coda Tysis"]);
    expect(vendorOffers(doc, "tenet", NOW)).toEqual([
      { vendor: "tenet", name: "Tenet Livia", element: "Radiation", bonus: 36.4 },
    ]);
  });

  it("shows nothing from before the rotation", () => {
    const doc = parseAdversaryVendorsDoc(payload(CODA_START - 1));
    expect(vendorOffers(doc, "coda", NOW)).toEqual([]);
    expect(vendorOffers(doc, "tenet", NOW)).toHaveLength(1);
    expect(vendorOffers(null, "tenet", NOW)).toEqual([]);
  });

  it("tells what an offer is good for", () => {
    expect(offerUse(null, 25)).toBe("unowned");
    expect(offerUse(30, 30.1)).toBe("better");
    expect(offerUse(30, 30)).toBe("fusion");
    expect(offerUse(60, 60)).toBeNull();
  });
});
