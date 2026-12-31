import { expect, test } from "@playwright/test";

import { DB_GET_MASTERY } from "../config/shared/ipcChannels";
import {
  closeElectronTestHarness,
  evaluateInMain,
  launchElectronTestHarness,
  openView,
  setLayoutViewport,
  type ElectronTestHarness,
} from "./electronTestHarness";

// A roadmap card needs a whole mastery payload, so the DB handler is stubbed the
// way mastery-breakdown.spec.ts does it rather than seeding an inventory.
function masterable(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    name: "Item",
    internalName: "/Item",
    imageUrl: null,
    category: "Primary",
    categoryLabel: "Primary",
    status: "missing",
    rank: 0,
    maxRank: 30,
    isPrime: false,
    masteryReq: 0,
    vaulted: false,
    tradable: true,
    description: "",
    masteryXpRemaining: 3_000,
    currentlyOwned: false,
    components: [],
    drops: [],
    wikiaUrl: null,
    ...overrides,
  };
}

const BLUEPRINT = [{ name: "Blueprint", itemCount: 1, ownedCount: 0 }];

const mastery = {
  items: [
    // MR 13 against a rank 12 account, so the badge has to read as locked.
    masterable({
      name: "Kompressa",
      internalName: "/Kompressa",
      masteryReq: 13,
      marketBuyable: true,
      marketCredits: 15_000,
      components: BLUEPRINT,
    }),
    masterable({
      name: "Boltor",
      internalName: "/Boltor",
      marketBuyable: true,
      marketCredits: 25_000,
      components: BLUEPRINT,
    }),
    masterable({
      name: "Ignis",
      internalName: "/Ignis",
      dojoResearch: true,
      marketBuyable: true,
      marketCredits: 30_000,
      components: BLUEPRINT,
    }),
  ],
  stats: {
    total: 3,
    mastered: 0,
    inProgress: 0,
    missing: 3,
    byCategory: { Primary: { total: 3, mastered: 0, inProgress: 0, missing: 3 } },
    profileMastery: { rank: 12, totalXp: 1_000_000 },
  },
};

test("the roadmap marks the mastery rank, Market blueprints and dojo research", async () => {
  test.setTimeout(180_000);
  let harness: ElectronTestHarness | undefined;
  try {
    harness = await launchElectronTestHarness("wfh-mastery-roadmap-");
    const { app, page } = harness;
    await evaluateInMain(
      app,
      ({ ipcMain }, payload) => {
        ipcMain.removeHandler(payload.channel);
        ipcMain.handle(payload.channel, () => payload.data);
      },
      { channel: DB_GET_MASTERY, data: mastery },
    );
    await page.reload();
    await setLayoutViewport(page, 1440, 1100);
    await openView(page, "mastery");
    await page.locator('[data-tour-tab="roadmap"]').first().click();

    const cards = page.locator("[data-roadmap-mr]");
    await expect(cards.first()).toBeVisible({ timeout: 30_000 });

    // MR 13 on a rank 12 account is the locked case; MR 0 items carry no badge.
    const locked = page.locator("[data-roadmap-mr-locked]");
    await expect(locked).toHaveCount(1);
    await expect(locked).toHaveAttribute("data-roadmap-mr", "13");

    // Both Market blueprints and the dojo tag live on the same shared card.
    await expect(page.locator('[data-roadmap-dojo="true"]')).toHaveCount(1);
    const easyText = await page.locator("#content").innerText();
    expect(easyText).not.toContain("mastery.roadmap.");
    expect(easyText).toMatch(/25[.,\s]?000/);

    await page.screenshot({ path: test.info().outputPath("mastery-roadmap.png") });
  } finally {
    await closeElectronTestHarness(harness);
  }
});

const EASY_XP = 51_000;

const bannerMastery = {
  items: Array.from({ length: 17 }, (_, index) =>
    masterable({
      name: `Weapon ${index}`,
      internalName: `/Weapon${index}`,
      currentlyOwned: true,
      masteryXpRemaining: EASY_XP / 17,
    }),
  ),
  stats: {
    total: 663,
    mastered: 412,
    inProgress: 37,
    missing: 214,
    byCategory: { Primary: { total: 663, mastered: 412, inProgress: 37, missing: 214 } },
    profileMastery: { rank: 16, totalXp: 698_400 },
  },
};

test("the mastery banner projects what the roadmap shows on the rank bar", async () => {
  test.setTimeout(180_000);
  let harness: ElectronTestHarness | undefined;
  try {
    harness = await launchElectronTestHarness("wfh-mastery-banner-");
    const { app, page } = harness;
    await evaluateInMain(
      app,
      ({ ipcMain }, payload) => {
        ipcMain.removeHandler(payload.channel);
        ipcMain.handle(payload.channel, () => payload.data);
      },
      { channel: DB_GET_MASTERY, data: bannerMastery },
    );
    await page.reload();
    await setLayoutViewport(page, 1440, 900);
    await openView(page, "mastery");
    const banner = page.locator("[data-mastery-summary]");
    await page.locator('[data-tour-tab="collection"]').first().click();
    await expect(banner.locator("[data-mastery-rank]")).toContainText("MR 16", { timeout: 30_000 });

    // The collection shows the account as it stands.
    await expect(banner.locator("[data-mastery-segment]")).toHaveCount(1);
    await expect(banner.locator("[data-mastery-gain]")).toHaveCount(0);
    await expect(banner).toContainText(/MR 17 in 24[.,\s]?100 XP/);
    await page.screenshot({ path: test.info().outputPath("banner-collection.png") });

    await page.locator('[data-tour-tab="roadmap"]').first().click();
    const option = (name: string) => page.locator(`[data-roadmap-option="${name}"]`);
    const gains = banner.locator("[data-mastery-gain]");
    await expect(gains).toHaveCount(1);
    await expect(gains).toHaveAttribute("data-mastery-gain", "easy");
    await expect(banner.locator("[data-mastery-ring]")).toBeVisible();
    await expect(banner.locator('[data-mastery-reached="17"]')).toBeVisible();
    const mark = banner.locator('[data-mastery-mark="17"]');
    await expect(mark).toHaveAttribute("data-mark-source", "easy");
    await expect(banner).toContainText(/MR 18 in 60[.,\s]?600 XP/);
    expect((await banner.boundingBox())?.height ?? 0).toBeLessThan(170);
    await page.screenshot({ path: test.info().outputPath("banner-roadmap.png") });

    // An empty selection drops the projection without moving the filters.
    const search = page.locator('[data-tour="mastery-roadmap"] [data-search-focus]');
    const before = await option("easy").boundingBox();
    await search.fill("nothing has this name");
    await expect(mark).toHaveCount(0);
    await expect(banner.locator("[data-mastery-segment]")).toHaveCount(1);
    await expect(page.locator("[data-roadmap-shown]")).toHaveAttribute("data-roadmap-shown", "0");
    expect((await option("easy").boundingBox())?.y).toBeCloseTo(before?.y ?? -1, 0);
    await page.locator("[data-roadmap-reset]").click();
    await expect(mark).toBeVisible();

    await option("Primary").click();
    await page.reload();
    await openView(page, "mastery");
    await expect(option("Primary")).toHaveAttribute("aria-pressed", "true", { timeout: 30_000 });
    await expect(option("prime")).toBeDisabled();
    await expect(mark).toBeVisible();

    await setLayoutViewport(page, 900, 900);
    const overflow = await banner.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({ path: test.info().outputPath("banner-roadmap-900.png") });
  } finally {
    await closeElectronTestHarness(harness);
  }
});
