import { test, expect, type Page } from "@playwright/test";

import {
  closeElectronTestHarness,
  launchElectronTestHarness,
  setLayoutViewport,
  type ElectronTestHarness,
} from "./electronTestHarness";

const GRID = "#content .view.active [data-mastery-grid]";

async function gridCount(page: Page): Promise<number> {
  return Number(await page.locator(GRID).getAttribute("data-item-count"));
}

// The grid mounts only the rows near the viewport, so reading every card means
// scrolling the list through.
async function allGridNames(page: Page): Promise<string[]> {
  return page.evaluate(async (grid) => {
    const scroller = document.getElementById("content");
    if (!scroller) return [];
    const frames = (): Promise<void> =>
      new Promise((resolve) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
      );
    const seen = new Set<string>();
    scroller.scrollTop = 0;
    await frames();
    for (;;) {
      document.querySelectorAll(`${grid} .item-name`).forEach((name) => {
        seen.add(name.textContent?.trim() ?? "");
      });
      if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1) break;
      scroller.scrollTop += Math.max(100, scroller.clientHeight / 2);
      await frames();
    }
    scroller.scrollTop = 0;
    return [...seen];
  }, GRID);
}

test.describe("Mastery subsumed filter", () => {
  test.setTimeout(180_000);

  let harness: ElectronTestHarness;
  let page: Page;

  test.beforeAll(async () => {
    harness = await launchElectronTestHarness("wfh-mastery-subsumed-e2e-", {
      inventory: {
        Suits: [{ ItemType: "/Lotus/Powersuits/Rhino/Rhino", ItemId: { $oid: "a1" }, XP: 1000000 }],
        InfestedFoundry: { ConsumedSuits: [{ s: "/Lotus/Powersuits/Ninja/Ninja" }] },
      },
    });
    page = harness.page;
    await page.locator('#sidebar [data-view="mastery"]').click();
  });

  test.afterAll(async () => {
    await closeElectronTestHarness(harness);
  });

  test("tri-state drops everything that can never be subsumed", async () => {
    const select = page.locator("#content .view.active select[data-subsumed]");
    await expect(select).toBeVisible({ timeout: 60_000 });
    const names = page.locator(`${GRID} .item-name`);
    await expect(names.first()).toBeVisible();
    const allCount = await gridCount(page);
    expect(allCount).toBeGreaterThan(100);
    // Windowed: far fewer cards mount than the list holds.
    expect(await names.count()).toBeLessThan(allCount);

    await select.selectOption("yes");
    await expect(names).toHaveText(["Ash"]);

    // Only base warframes survive "no": primes and non-frames have no flag.
    await select.selectOption("no");
    await expect.poll(() => gridCount(page)).toBeGreaterThan(30);
    const noCount = await gridCount(page);
    expect(noCount).toBeLessThan(allCount / 2);
    const noNames = await allGridNames(page);
    expect(noNames).toHaveLength(noCount);
    expect(noNames.filter((name) => /Prime/.test(name))).toEqual([]);
    expect(noNames).not.toContain("Ash");
  });

  test("mastery banner stays compact at full width", async () => {
    // Viewport emulation, not setBounds: a runner display can be narrower than
    // 1800px and Windows clamps the window to it.
    await setLayoutViewport(page, 1800, 900);
    await page.waitForFunction(() => window.innerWidth >= 1700);
    await page.locator("#content .view.active select[data-subsumed]").selectOption("all");
    const banner = page.locator("#content .view.active [data-mastery-summary]");
    await expect(banner).toBeVisible();
    await expect(banner.locator("[data-mastery-ring]")).toBeVisible();
    await expect(banner.locator("[data-summary-item]")).toHaveCount(4);

    // One text row plus the rank bar; the categories belong to the roadmap tab.
    await expect.poll(async () => (await banner.boundingBox())?.height ?? 0).toBeLessThan(100);
    await expect(banner.locator("[data-mastery-category]")).toHaveCount(0);
  });
});
