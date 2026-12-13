import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../services/logger", () => ({
  withScope: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

const live = new Map<string, number>();
let liveStats: Record<string, unknown[]> | null = null;
vi.mock("../../services/publicExportSource", () => ({
  getLiveDisposition: (uniqueName: string) => live.get(uniqueName) ?? null,
  getLiveRivenStats: () => liveStats,
}));

import { correctScannedStats, gradeRiven } from "../../services/rivenGrading";
import * as rivenData from "../../services/rivenData";
import { RETIRED_DISPOSITION } from "./rivenRetiredDisposition";

const ATOMOS = "/Lotus/Weapons/Grineer/Pistols/HeatGun/GrnHeatGun";
const BOAR_PRIME = "/Lotus/Weapons/Tenno/Shotgun/PrimeBoar";
const SHOTGUN_RIVEN = "/Lotus/Upgrades/Mods/Randomized/LotusShotgunRandomModRare";

// A roll-screen card scanned after DE moved Atomos from 0.95 to 1.2.
const ATOMOS_CARD = [
  { name: "Multishot", positive: true, value: 141.4 },
  { name: "Critical Damage", positive: true, value: 105.3 },
  { name: "Damage", positive: true, value: 268 },
  { name: "Damage to Grineer", positive: false, value: 0.56, multiplier: true },
];

// "Boar Parci-ignitak": parci is Ammo Efficiency, a roll Update 44 added.
const BOAR_CARD = [
  { name: "Reload Speed", positive: true, value: 54.8 },
  { name: "Heat", positive: true, value: 102.1 },
  { name: "Ammo Efficiency", positive: true, value: 54 },
  { name: "Damage to Grineer", positive: false, value: 0.58, multiplier: true },
];

function grade(weapon: string, card: typeof ATOMOS_CARD) {
  const { stats } = correctScannedStats(weapon, card);
  return gradeRiven(weapon, stats)!;
}

describe("live riven dispositions", () => {
  afterEach(() => live.clear());

  it("falls back to the bundled disposition before DE's export loads", () => {
    expect(rivenData.getWeaponDisposition("Atomos")).toBe(RETIRED_DISPOSITION);
  });

  // Atomos' disposition before Hotfix 44.1.3: a live value that differs from the
  // bundled one wins, and this card's rolls then all clamp to the edge.
  it("takes DE's live disposition over the bundled one", () => {
    live.set(ATOMOS, 0.95);
    expect(rivenData.getWeaponDisposition("Atomos")).toBe(0.95);
    expect(grade("Atomos", ATOMOS_CARD).stats.every((s) => s.rollFloat === 1)).toBe(true);
  });

  it("grades the card inside its range on DE's live disposition", () => {
    live.set(ATOMOS, 1.2);
    expect(rivenData.getWeaponDisposition("Atomos")).toBe(1.2);
    expect(rivenData.getFamilyVariants("Atomos")).toEqual([{ name: "Atomos", disposition: 1.2 }]);

    const rolls = grade("Atomos", ATOMOS_CARD).stats.map((s) => s.rollFloat);
    for (const roll of rolls) {
      expect(roll).toBeGreaterThan(0.6);
      expect(roll).toBeLessThan(0.95);
    }
  });
});

// Merged rolls stay merged, so the bundled-only case runs first.
describe("live riven rolls", () => {
  afterEach(() => live.clear());

  // The bundled export ranges the Update 44 rolls since 0.6.14.
  it("grades an Update 44 roll from the bundled export before DE's live table loads", () => {
    live.set(BOAR_PRIME, 1.2);
    const ammo = grade("Boar Prime", BOAR_CARD).stats.find((s) => s.name === "Ammo Efficiency");
    expect(ammo?.grade).not.toBe("?");
  });

  it("grades the roll once DE's live stat table is in", () => {
    live.set(BOAR_PRIME, 1.2);
    liveStats = {
      [SHOTGUN_RIVEN]: [
        {
          tag: "WeaponAmmoEfficiency",
          baseValue: -0.005,
          label: "|val|% Ammo Efficiency",
          prefix: "parci",
          suffix: "pia",
        },
      ],
    };
    expect(rivenData.findUpgradeEntry(SHOTGUN_RIVEN, "WeaponAmmoEfficiency")?.displayName).toBe(
      "Ammo Efficiency",
    );

    const graded = grade("Boar Prime", BOAR_CARD);
    for (const stat of graded.stats) {
      expect(stat.grade, stat.name).not.toBe("?");
      expect(stat.rollFloat, stat.name).toBeGreaterThan(0);
      expect(stat.rollFloat, stat.name).toBeLessThan(1);
    }
  });
});
