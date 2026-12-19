import { test, expect } from "@playwright/test";

import { SYSTEM_CONFIRM } from "../config/shared/ipcChannels";

import {
  closeElectronTestHarness,
  evaluateInMain,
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

  test("prices a target, suggests a lock and follows the plan", async () => {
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
    await expect(planner.locator("[data-riven-planner-odds]")).toContainText(/1 in [\d,]+/);
    await expect(planner.locator("[data-riven-planner-stage]")).toHaveCount(1);

    // Free cycling costs far more than holding Critical Chance once it rolls.
    const suggestion = planner.locator("[data-riven-planner-suggestion]");
    await expect(suggestion).toContainText("Critical Chance");
    await planner.getByRole("button", { name: "Apply" }).click();
    await expect(planner.locator("[data-riven-planner-stage]")).toHaveCount(3);
    await expect(planner.locator('[data-riven-planner-stage="lock"]')).toBeVisible();
    await expect(suggestion).toHaveCount(0);

    // The plan edited last is the one the overlay follows, with no box to tick.
    await expect(planner.locator("[data-riven-planner-follow]")).toBeChecked();
    await expect
      .poll(async () => (await page.evaluate(() => window.api.getRivenPlannerState())).active)
      .toBe("Soma");
    const saved = await page.evaluate(() => window.api.getRivenPlannerState());
    expect(saved.entries.Soma.plan.positives[0]).toEqual(["WeaponCritChanceMod"]);
    expect(saved.entries.Soma.plan.lock?.slot).toBe(0);

    await page.screenshot({ path: test.info().outputPath("riven-planner.png"), fullPage: true });

    // Deleting forgets the plan and stops the overlay from following it.
    await evaluateInMain(
      harness!.app,
      ({ ipcMain }, channel) => {
        ipcMain.removeHandler(channel);
        ipcMain.handle(channel, () => true);
      },
      SYSTEM_CONFIRM,
    );
    await planner.locator("[data-riven-planner-delete]").click();
    await expect(planner.locator('input[type="text"]')).toHaveValue("");
    await expect(planner.locator('[data-riven-planner-slot="0"]')).toHaveCount(0);
    await expect
      .poll(async () => (await page.evaluate(() => window.api.getRivenPlannerState())).active)
      .toBeNull();
    const after = await page.evaluate(() => window.api.getRivenPlannerState());
    expect(after.entries.Soma).toBeUndefined();
  });
});
