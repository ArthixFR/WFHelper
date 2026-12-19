import { test, expect } from "@playwright/test";

import { SYSTEM_CONFIRM } from "../config/shared/ipcChannels";

import {
  closeElectronTestHarness,
  evaluateInMain,
  launchElectronTestHarness,
  openView,
  overlayWindow,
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

  test("the new-roll panel shows the plan status and each stat's range", async () => {
    const app = harness!.app;
    await evaluateInMain(app, async ({ app: electronApp }) => {
      const moduleApi = process.getBuiltinModule("module") as {
        createRequire: (filename: string) => (id: string) => Record<string, unknown>;
      };
      const load = moduleApi.createRequire(`${electronApp.getAppPath()}/.electron-build/main.js`);
      (load("./ipc/rivenOverlayIpc.js").onRivenSessionOpen as () => void)();
    });
    const right = await overlayWindow(harness!, "side=right");
    await expect(right.locator("#panel-label")).toHaveText("New roll", { timeout: 30_000 });

    await evaluateInMain(app, ({ BrowserWindow }) => {
      const stats = [
        { name: "Critical Chance", value: 150, positive: true, grade: "B", rollFloat: 0.5 },
        { name: "Multishot", value: 88.4, positive: true, grade: "A", rollFloat: 0.8 },
        { name: "Fire Rate", value: 60.1, positive: true, grade: "C", rollFloat: 0.2 },
        { name: "Zoom", value: 40.2, positive: false, grade: "B", rollFloat: 0.5 },
      ];
      const progress = {
        weapon: "Soma",
        target: false,
        layoutOk: true,
        matched: 2,
        slots: 4,
        matchedTags: ["WeaponCritChanceMod", "WeaponZoomFovMod"],
        matchedStats: ["Critical Chance", "Zoom"],
        lockTag: "WeaponCritChanceMod",
        lockStat: "Critical Chance",
        lockHeld: false,
        lockReady: true,
        spliceTags: null,
        spliceStats: null,
        spliceReady: false,
        goal: { kind: "final", then: true, chance: 1 / 190, rolls: 190 },
      };
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.webContents.getURL().includes("side=right")) continue;
        win.webContents.send("riven-grading-roll", {
          left: null,
          right: { stats, overallGrade: "B", attributeGrade: "Good" },
        });
        win.webContents.send("riven-plan-progress", progress);
      }
    });

    const box = right.locator("#plan-progress");
    await expect(box).toBeVisible();
    await expect(box).toContainText("Keep this cycle, then lock Critical Chance");
    await expect(box).toContainText("2/4 target stats");
    await expect(box).toContainText("right layout");
    await expect(box).toContainText("Then: the whole target, 1 in 190 per cycle");
    const rows = right.locator("#stats-list .stat-row");
    // An open lock asks for the lock, a star marks the other stat the target wants.
    await expect(rows.nth(0)).toHaveAttribute("data-plan-mark", "toLock");
    await expect(rows.nth(1)).toHaveAttribute("data-plan-mark", "");
    await expect(rows.nth(3)).toHaveAttribute("data-plan-mark", "wanted");
    await expect(rows.nth(0).locator(".plan-mark")).toHaveAttribute("title", "Lock this stat");
    // 150 at a mid roll spans 135 to 165.
    await expect(right.locator(".roll-range").first()).toHaveText("135.0165.0");
    await right.screenshot({ path: test.info().outputPath("riven-overlay-plan.png") });

    // Once the lock carries over from the previous card it shows closed.
    await evaluateInMain(app, ({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.webContents.getURL().includes("side=right")) continue;
        win.webContents.send("riven-plan-progress", {
          weapon: "Soma",
          target: false,
          layoutOk: true,
          matched: 2,
          slots: 4,
          matchedTags: ["WeaponCritChanceMod", "WeaponZoomFovMod"],
          matchedStats: ["Critical Chance", "Zoom"],
          lockTag: "WeaponCritChanceMod",
          lockStat: "Critical Chance",
          lockHeld: true,
          lockReady: false,
          spliceTags: null,
          spliceStats: null,
          spliceReady: false,
          goal: { kind: "final", then: false, chance: 1 / 190, rolls: 190 },
        });
      }
    });
    await expect(rows.nth(0)).toHaveAttribute("data-plan-mark", "locked");
    await expect(box).toContainText("Goal: the whole target, 1 in 190 per cycle");
    await expect(box).not.toContainText("then lock");
    await right.screenshot({ path: test.info().outputPath("riven-overlay-locked.png") });

    // Without a plan, a stat kept at its exact value shows locked on both cards.
    const left = await overlayWindow(harness!, "side=left");
    await evaluateInMain(app, ({ BrowserWindow }) => {
      const card = (rest: { name: string; value: number }) => ({
        stats: [
          { name: "Multishot", value: 88.4, positive: true, grade: "A", rollFloat: 0.8 },
          { ...rest, positive: true, grade: "B", rollFloat: 0.5 },
        ],
        overallGrade: "B",
        attributeGrade: "Good",
      });
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.webContents.getURL().includes("riven-overlay")) continue;
        win.webContents.send("riven-plan-progress", null);
        win.webContents.send("riven-grading-roll", {
          left: card({ name: "Damage", value: 120 }),
          right: card({ name: "Fire Rate", value: 60.1 }),
          held: ["Multishot"],
        });
      }
    });
    // In interactive mode each panel has its own rescan, the new roll's for its card only.
    await evaluateInMain(app, ({ BrowserWindow }) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (win.webContents.getURL().includes("riven-overlay")) {
          win.webContents.send("overlay-interaction-mode", { interactive: true });
        }
      }
    });
    await expect(right.locator("#btn-rescan")).toBeVisible();
    await expect(right.locator("#btn-rescan")).toHaveAttribute("title", "Rescan the new roll only");
    await expect(left.locator("#btn-rescan")).toHaveAttribute(
      "title",
      "Rescan card and linked weapon",
    );

    for (const panel of [left, right]) {
      const first = panel.locator("#stats-list .stat-row").first();
      await expect(first).toHaveAttribute("data-plan-mark", "locked");
      await expect(panel.locator("#stats-list .stat-row").nth(1)).toHaveAttribute(
        "data-plan-mark",
        "",
      );
    }
  });
});
