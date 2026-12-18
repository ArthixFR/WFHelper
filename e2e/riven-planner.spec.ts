import { test, expect } from "@playwright/test";

import {
  closeElectronTestHarness,
  launchElectronTestHarness,
  openView,
  type ElectronTestHarness,
} from "./electronTestHarness";

test.describe("riven roll planner", () => {
  test.setTimeout(180_000);

  let harness: ElectronTestHarness | undefined;

  test.beforeAll(async () => {
    harness = await launchElectronTestHarness("wfh-riven-planner-", {
      inventory: { Suits: [], Upgrades: [] },
    });
    await openView(harness.page, "rivens");
    await harness.page.locator('[data-tour-tab="planner"]').click();
    await expect(harness.page.locator("[data-riven-planner]")).toBeVisible({ timeout: 30_000 });
  });

  test.afterAll(async () => {
    await closeElectronTestHarness(harness);
  });

  test("prices a target, plans a lock and follows it in the overlay", async () => {
    const page = harness!.page;
    const planner = page.locator("[data-riven-planner]");

    await planner.locator('input[type="text"]').fill("Soma");
    await planner.getByRole("button", { name: "Soma", exact: true }).click();
    const firstSlot = planner.locator('[data-riven-planner-slot="0"]');
    await expect(firstSlot).toBeVisible();

    await firstSlot.locator("select").selectOption("WeaponCritChanceMod");
    await planner
      .locator('[data-riven-planner-slot="1"] select')
      .selectOption("WeaponCritDamageMod");
    await expect(planner.locator("[data-riven-planner-totals]")).toContainText(/\d/);
    await expect(planner.locator("[data-riven-planner-stage]")).toHaveCount(1);

    await firstSlot.getByRole("button", { name: "Lock" }).click();
    await expect(planner.locator("[data-riven-planner-stage]")).toHaveCount(3);
    await expect(planner.locator('[data-riven-planner-stage="lock"]')).toBeVisible();

    await planner.locator("[data-riven-planner-follow]").check();
    await expect
      .poll(async () => (await page.evaluate(() => window.api.getRivenPlannerState())).active)
      .toBe("Soma");
    const saved = await page.evaluate(() => window.api.getRivenPlannerState());
    expect(saved.entries.Soma.plan.positives[0]).toEqual(["WeaponCritChanceMod"]);
    expect(saved.entries.Soma.plan.lock?.slot).toBe(0);

    await page.screenshot({ path: test.info().outputPath("riven-planner.png"), fullPage: true });
  });
});
