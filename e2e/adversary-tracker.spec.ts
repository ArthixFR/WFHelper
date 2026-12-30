import { expect, test } from "@playwright/test";

import {
  closeElectronTestHarness,
  launchElectronTestHarness,
  openView,
  setLayoutViewport,
  type ElectronTestHarness,
} from "./electronTestHarness";

function weapon(itemType: string, tag: string, value: number): Record<string, unknown> {
  return {
    ItemType: itemType,
    XP: 900_000,
    Polarized: 5,
    UpgradeFingerprint: JSON.stringify({ compat: itemType, buffs: [{ Tag: tag, Value: value }] }),
  };
}

const NUKOR = "/Lotus/Weapons/Grineer/KuvaLich/Secondaries/Nukor/KuvaNukor";

test("kuva, tenet and coda weapons have their own mastery tab", async () => {
  test.setTimeout(180_000);
  let harness: ElectronTestHarness | undefined;
  const pageErrors: string[] = [];
  try {
    harness = await launchElectronTestHarness("wfh-adversary-tab-", {
      inventory: {
        Suits: [],
        Pistols: [
          weapon(NUKOR, "InnateMagDamage", 652783104),
          weapon(NUKOR, "InnateHeatDamage", 0),
        ],
        LongGuns: [
          weapon(
            "/Lotus/Weapons/Infested/InfestedLich/LongGuns/CodaHema",
            "InnateRadDamage",
            1073741823,
          ),
        ],
      },
      onPage: (page) => {
        page.on("pageerror", (error) => pageErrors.push(error.message));
      },
    });
    const { page } = harness;
    await setLayoutViewport(page, 1440, 900);
    await openView(page, "mastery");

    const viewTabs = page.locator('[data-tour="mastery-view-tabs"]');
    await viewTabs.locator('[data-tour-tab="adversary"]').click();
    const tracker = page.locator("[data-adversary-tracker]");
    const cards = tracker.locator("[data-adversary-card]");
    const nukor = tracker.locator('[data-adversary-card="Kuva Nukor"]');
    await expect(nukor).toBeVisible({ timeout: 90_000 });

    // The best copy is shown, the second one is counted.
    await expect(nukor.locator("[data-adversary-valence]")).toHaveText("46.3% Magnetic");
    await expect(nukor.locator("[data-adversary-copies]")).toHaveText("x2");
    await expect(nukor.locator("[data-adversary-line]")).toHaveText("Rank 40/40 · Forma 5/5");
    await expect(cards.first()).toHaveAttribute("data-adversary-card", "Coda Hema");

    const option = (row: string, key: string) =>
      tracker.locator(`[data-adversary-filter="${row}"] [data-adversary-option="${key}"]`);
    await option("faction", "kuva").click();
    await expect(tracker.locator('[data-adversary-faction="coda"]')).toHaveCount(0);
    await option("slot", "archgun").click();
    await expect(cards).toHaveCount(2);
    await option("slot", "all").click();
    await option("state", "owned").click();
    await expect(cards).toHaveCount(1);

    // Filters come back with the view.
    await page.reload();
    await openView(page, "mastery");
    await expect(nukor).toBeVisible({ timeout: 90_000 });
    await expect(cards).toHaveCount(1);
    await expect(option("faction", "kuva")).toHaveAttribute("aria-pressed", "true");

    // The shop alerts are off until asked for, and their options wait for that.
    const toggle = tracker.locator("[data-adversary-alerts-toggle]");
    await toggle.click();
    const enabled = tracker.locator('[data-setting="adversary-alerts-enabled"] input');
    const fusion = tracker.locator('[data-setting="adversary-alerts-fusion"] input');
    await expect(enabled).not.toBeChecked();
    await expect(fusion).toBeDisabled();
    await enabled.check();
    await expect(fusion).toBeEnabled();
    await expect(toggle).toHaveText("Shop alerts: on");
    await page.screenshot({
      animations: "disabled",
      path: test.info().outputPath("adversary-tab.png"),
    });
    await enabled.uncheck();
    await expect(toggle).toHaveText("Shop alerts: off");
    expect(pageErrors).toEqual([]);
  } finally {
    if (harness) await closeElectronTestHarness(harness);
  }
});
