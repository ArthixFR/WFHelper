import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("../../services/logger", () => ({
  withScope: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

import { setGameLocale } from "../../services/gameLocale";
import { buildPlannerWeapon, plannerWeaponNames } from "../../services/rivenPools";

function traitOf(weapon: string, tag: string) {
  const built = buildPlannerWeapon(weapon);
  if (!built) throw new Error(`${weapon} has no planner pool`);
  const trait = built.traits.find((t) => t.tag === tag);
  if (!trait) throw new Error(`${weapon} has no ${tag}`);
  return trait;
}

afterEach(() => {
  setGameLocale("en");
});

describe("buildPlannerWeapon", () => {
  it("keeps physical traits the weapon deals a real share of", () => {
    // Soma: 1.2 Impact, 4.8 Puncture, 6 Slash.
    expect(traitOf("Soma", "WeaponImpactDamageMod").positive).toBe("excluded");
    expect(traitOf("Soma", "WeaponArmorPiercingDamageMod").positive).toBe("allowed");
    expect(traitOf("Soma", "WeaponSlashDamageMod").negative).toBe("allowed");
  });

  it("rolls Projectile Speed on projectile weapons only", () => {
    expect(traitOf("Soma", "WeaponProjectileSpeedMod").positive).toBe("excluded");
    expect(traitOf("Acceltra", "WeaponProjectileSpeedMod").positive).toBe("allowed");
  });

  it("keeps elements positive only", () => {
    const cold = traitOf("Soma", "WeaponFreezeDamageMod");
    expect(cold.positive).toBe("allowed");
    expect(cold.negative).toBe("excluded");
  });

  it("marks companion-only removals as vintage", () => {
    const zoom = traitOf("Vulklok", "WeaponZoomFovMod");
    expect(zoom.positive).toBe("excluded");
    expect(zoom.vintage).toBe(true);
    expect(traitOf("Soma", "WeaponZoomFovMod").vintage).toBe(false);
  });

  it("gives hound weapons the melee pool without the companion-only removals", () => {
    expect(buildPlannerWeapon("Akaten")?.rivenType).toBe("Melee");
    const combo = traitOf("Lacerten", "ComboDurationMod");
    expect(combo.positive).toBe("excluded");
    expect(combo.vintage).toBe(true);
    expect(traitOf("Skana", "ComboDurationMod").positive).toBe("allowed");
  });

  it("leaves modular physical traits unresolved", () => {
    const kitgun = plannerWeaponNames().find((n) => n === "Catchmoon");
    expect(kitgun).toBe("Catchmoon");
    expect(traitOf("Catchmoon", "WeaponSlashDamageMod").positive).toBe("unresolved");
  });

  it("lists splices with their recipes, never as rolls", () => {
    const soma = buildPlannerWeapon("Soma");
    expect(soma?.rivenType).toBe("Rifle");
    expect(soma?.traits.some((t) => t.tag === "WeaponCorrosiveDamageMod")).toBe(false);
    const corrosive = soma?.splices.find((s) => s.tag === "WeaponCorrosiveDamageMod");
    expect(corrosive?.recipes).toEqual([["WeaponToxinDamageMod", "WeaponElectricityDamageMod"]]);
    const weakPoint = soma?.splices.find((s) => s.tag === "WeaponWeakpointDamage");
    expect(weakPoint?.recipes).toHaveLength(2);
  });

  it("names traits in the game language", () => {
    setGameLocale("fr");
    const soma = buildPlannerWeapon("Soma");
    expect(soma?.traits.find((t) => t.tag === "WeaponCritChanceMod")?.name).toBe(
      "de Chances de Critique",
    );
    expect(soma?.splices.find((s) => s.tag === "WeaponWeakpointDamage")?.name).toBe(
      "de Dégâts aux Points Faibles",
    );
  });

  it("returns null for a weapon without a riven", () => {
    expect(buildPlannerWeapon("Not A Weapon")).toBeNull();
  });
});
