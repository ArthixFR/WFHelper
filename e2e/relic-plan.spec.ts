import fs from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import {
  closeElectronTestHarness,
  launchElectronTestHarness,
  LAYOUT_SIZES,
  openView,
  overlayWindow,
  setFontScale,
  setLayoutViewport,
  writeHarnessInventory,
  type ElectronTestHarness,
} from "./electronTestHarness";

const PROJECTIONS = "/Lotus/Types/Game/Projections/";
const FRAME_PARTS = "/Lotus/Types/Recipes/WarframeRecipes/";
const WEAPON_PARTS = "/Lotus/Types/Recipes/Weapons/WeaponParts/";
// Real relics, so the sets, the relics and their odds come from the game's own data.
const RELICS: Record<string, number> = {
  T1VoidProjectionGyrePrimeDBronze: 4, // Lith G14: Lavos Chassis
  T1VoidProjectionCitrinePrimeBPlatinum: 2, // Lith L8: Lavos Systems
  T2VoidProjectionCitrinePrimeABronze: 5, // Meso C11: Lavos Chassis
  T2VoidProjectionCitrinePrimeBBronze: 2, // Meso V17: Lavos Blueprint
  T4VoidProjectionVorunaPrimeBBronze: 4, // Axi D6: Lavos Chassis, Cedo Barrel
};

const stack = (ItemType: string, ItemCount = 1) => ({ ItemType, ItemCount });
/** An ObjectId starts with its time in seconds. */
const syncedAt = (ms: number) => ({
  $oid: `${Math.floor(ms / 1000)
    .toString(16)
    .padStart(8, "0")}${"0".repeat(16)}`,
});

function inventory(change: { parts?: string[]; syncMs?: number } = {}) {
  return {
    Suits: [],
    LastInventorySync: syncedAt(change.syncMs ?? Date.now() - 3_600_000),
    LevelKeys: Object.entries(RELICS).map(([name, count]) => stack(PROJECTIONS + name, count)),
    Recipes: [
      stack(`${FRAME_PARTS}LavosPrimeHelmetBlueprint`),
      ...(change.parts ?? []).map((part) => stack(part)),
    ],
    MiscItems: [stack(`${WEAPON_PARTS}CedoPrimeStock`)],
  };
}

const logLine = (t: number, text: string) => `${t.toFixed(3)} ${text}\r\n`;

async function addSet(page: Page, name: string): Promise<void> {
  const picker = page.locator("[data-relic-plan-picker]");
  if (!(await picker.isVisible())) await page.locator("[data-relic-plan-add]").click();
  await picker.locator("input").fill(name);
  await picker.locator(`[data-relic-plan-option="${name}"]`).click();
  await expect(page.locator(`[data-relic-plan-goal="${name}"]`)).toBeVisible();
}

const part = (page: Page, set: string, name: string) =>
  page
    .locator(`[data-relic-plan-goal="${set}"] [data-relic-plan-part]`)
    .filter({ hasText: new RegExp(`^${name}$`) });

test.describe("relic plan", () => {
  // Each test goes on from where the one before left the app.
  test.describe.configure({ mode: "serial" });

  let harness: ElectronTestHarness | undefined;
  let eeLog = "";
  const errors: string[] = [];

  test.beforeAll(async () => {
    eeLog = test.info().outputPath("EE.log");
    fs.writeFileSync(eeLog, "0.100 Sys [Diag]: Build Label: test\r\n");
    harness = await launchElectronTestHarness("wfh-relic-plan-", {
      inventory: inventory(),
      env: { WFHELPER_EE_LOG: eeLog },
      onPage: async (page) => {
        page.on("pageerror", (error) => errors.push(error.message));
      },
    });
  });
  test.afterAll(async () => closeElectronTestHarness(harness));

  test("lists what to open for the chosen sets, and follows the openings in game", async () => {
    test.setTimeout(180_000);
    const { page } = harness!;
    await setLayoutViewport(page, 1440, 1000);
    await openView(page, "relics");
    await page.locator('[data-relic-view="plan"]').click();
    await addSet(page, "Lavos Prime");
    await addSet(page, "Cedo Prime");

    await expect(part(page, "Lavos Prime", "Neuroptics")).toHaveAttribute(
      "data-relic-plan-part",
      "held",
    );
    await expect(part(page, "Lavos Prime", "Chassis")).toHaveAttribute(
      "data-relic-plan-part",
      "wanted",
    );
    await expect(part(page, "Cedo Prime", "Receiver")).toHaveAttribute(
      "data-relic-plan-part",
      "none",
    );
    await expect(page.locator("[data-relic-plan-farm]")).toContainText("Cedo Receiver");
    const current = page.locator("[data-relic-plan-current]");
    await expect(current).toHaveAttribute("data-relic-plan-current", "Lith G14");
    await page.screenshot({ path: test.info().outputPath("relic-plan.png") });

    // Kept relics leave the list but stay in the table.
    const keep = page.locator('[data-relic-plan-row="Lith G14"] [data-relic-plan-keep]');
    await keep.click();
    await expect(current).toHaveAttribute("data-relic-plan-current", "Lith L8");
    await keep.click();
    await expect(current).toHaveAttribute("data-relic-plan-current", "Lith G14");

    // The game enters a Meso fissure and shows its relics.
    fs.appendFileSync(eeLog, logLine(100, "    activeMissionTag=VoidT2"));
    await expect(current).toHaveAttribute("data-relic-plan-current", "Meso C11");
    fs.appendFileSync(
      eeLog,
      logLine(101, "Script [Info]: ThemedProjectionManager.lua: LoadingCompleteEnd"),
    );
    const overlay = await overlayWindow(harness!, "mode=planner");
    overlay.on("pageerror", (error) => errors.push(error.message));
    const rows = overlay.locator("#plan-list .open-row");
    await expect(rows).toHaveCount(2);
    await expect(overlay.locator(".open-first")).toContainText("Meso C11");
    await expect(overlay.locator(".open-first")).toContainText("×5");
    await expect(overlay.locator("#planner-grid")).toBeHidden();
    await overlay.screenshot({ path: test.info().outputPath("relic-plan-overlay.png") });

    // No game to capture here, so only the log tells of the relic. A reward line this
    // close to the relic screen would pass for its preview cards.
    await page.waitForTimeout(3_500);
    fs.appendFileSync(
      eeLog,
      logLine(
        102,
        "Sys [Info]: VoidProjections: local player gets reward " +
          "/Lotus/StoreItems/Types/Recipes/WarframeRecipes/LavosPrimeChassisBlueprint",
      ) + logLine(102.1, "Script [Info]: ProjectionRewardChoice.lua: Got rewards"),
    );
    await page.waitForTimeout(3_500);
    fs.appendFileSync(
      eeLog,
      logLine(106, "Script [Info]: ProjectionRewardChoice.lua: Relic reward screen shut down"),
    );
    const opening = page.locator("[data-relic-plan-opening]");
    await expect(opening).toHaveAttribute("data-relic-plan-opening", "nothing");
    await expect(opening).toContainText("Nothing useful from Meso C11");
    await expect(current).toContainText("×4");
    await expect(overlay.locator(".open-news")).toContainText("Open Meso C11 again (left: 4).");

    await page.locator("[data-relic-plan-correct]").click();
    await page
      .locator("[data-relic-plan-choices] button")
      .filter({ hasText: "Lavos Chassis" })
      .click();
    await expect(opening).toHaveAttribute("data-relic-plan-opening", "took");
    await expect(part(page, "Lavos Prime", "Chassis")).toHaveAttribute(
      "data-relic-plan-part",
      "held",
    );
    await expect(current).toHaveAttribute("data-relic-plan-current", "Meso V17");
    await expect(overlay.locator(".open-first")).toContainText("Meso V17");
    await expect(overlay.locator(".open-news")).toContainText("Got Lavos Chassis");
    await page.screenshot({ path: test.info().outputPath("relic-plan-after.png") });
    await overlay.screenshot({ path: test.info().outputPath("relic-plan-overlay-after.png") });

    // Once the mission is over, the next inventory has it all and the openings go.
    fs.appendFileSync(eeLog, logLine(200, "Sys [Info]: EOM missionLocationUnlocked=1"));
    await page.waitForTimeout(1_500);
    writeHarnessInventory(
      harness!,
      inventory({
        parts: [`${FRAME_PARTS}LavosPrimeChassisBlueprint`],
        syncMs: Date.now() + 5_000,
      }),
    );
    await expect(opening).toHaveCount(0, { timeout: 30_000 });
    await expect(part(page, "Lavos Prime", "Chassis")).toHaveAttribute(
      "data-relic-plan-part",
      "held",
    );
    expect(errors).toEqual([]);
  });

  test("keeps the player's own order and reads in every size", async () => {
    const { page } = harness!;
    await page.locator("[data-relic-plan-sort]").selectOption("manual");
    const keys = () =>
      page
        .locator("[data-relic-plan-row]")
        .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-relic-plan-row")));
    const before = await keys();
    expect(before.length).toBeGreaterThan(1);
    await page.getByLabel("Group by era").uncheck();
    const flat = await keys();
    await page.locator(`[data-relic-plan-row="${flat[1]}"] .plan-grip`).press("ArrowUp");
    await expect.poll(keys).toEqual([flat[1], flat[0], ...flat.slice(2)]);
    await page.reload();
    await openView(page, "relics");
    await expect.poll(keys).toEqual([flat[1], flat[0], ...flat.slice(2)]);

    // French runs longer than English, so it fills every row first.
    await page.evaluate(() => localStorage.setItem("app-language", "fr"));
    for (const scale of [1, 1.2, 1.5]) {
      await setFontScale(page, scale);
      await openView(page, "relics");
      for (const { width, height } of [...LAYOUT_SIZES, { width: 1920, height: 1080 }]) {
        await setLayoutViewport(page, width, height);
        const spill = await page.locator("[data-relic-plan]").evaluate((plan) => {
          const edge = plan.getBoundingClientRect().right + 1;
          return Array.from(plan.querySelectorAll("article, aside, section, h3, button"))
            .filter((node) => !node.closest(".overflow-x-auto"))
            .filter((node) => node.getBoundingClientRect().right > edge)
            .map((node) => node.outerHTML.slice(0, 80));
        });
        expect(spill, `${width}x${height} at ${scale}`).toEqual([]);
        if (scale === 1.2) {
          await page.screenshot({ path: test.info().outputPath(`relic-plan-${width}.png`) });
        }
      }
    }
    await page.evaluate(() => localStorage.setItem("app-language", "en"));
    await setFontScale(page, null);
  });

  test("counts the relics held for each part in the set window", async () => {
    const { page } = harness!;
    await setLayoutViewport(page, 1440, 1000);
    await openView(page, "relics");
    await page.locator('[data-relic-plan-goal="Lavos Prime"] button').first().click();
    const dialog = page.locator("[data-item-detail]");
    await expect(dialog).toBeVisible();
    const held = (name: string) =>
      page.locator(".detail-components button").filter({ hasText: name });
    await expect(held("Chassis").locator("[data-component-relics]")).toHaveText("13 relics");
    await expect(held("Systems").locator("[data-component-relics]")).toHaveText("2 relics");
    await expect(held("Orokin Cell").locator("[data-component-relics]")).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("relic-plan-set.png") });
    await page.keyboard.press("Escape");
  });
});
