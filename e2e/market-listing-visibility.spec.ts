import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  closeElectronTestHarness,
  launchElectronTestHarness,
  openView,
  setWindowSize,
  type ElectronTestHarness,
} from "./electronTestHarness";

// Ids must satisfy the IPC validator's 24-hex WFM ObjectId shape.
function fixtureId(index: number): string {
  return index.toString(16).padStart(24, "0");
}

const SHOWN = fixtureId(1);
const HIDDEN = fixtureId(2);
const RANKED = fixtureId(3);
const BUY = fixtureId(11);
const SHOWN_RIVEN = fixtureId(21);
const HIDDEN_RIVEN = fixtureId(22);

function order(id: string, itemName: string, extra: Record<string, unknown> = {}) {
  const slug = itemName.toLowerCase().replace(/ /g, "_");
  return {
    id,
    orderType: "sell",
    platinum: 15,
    quantity: 2,
    visible: true,
    modRank: null,
    itemId: slug,
    itemName,
    itemUrlName: slug,
    itemThumb: null,
    ...extra,
  };
}

function attribute(urlName: string, label: string, value: number, positive: boolean) {
  return { urlName, label, value, positive };
}

function contract(id: string, extra: Record<string, unknown>) {
  return {
    id,
    itemName: "Rubico Riven",
    itemId: null,
    itemUrlName: "rubico",
    weaponUrlName: "rubico",
    rivenSuffix: "acri-satican",
    itemThumb: null,
    platinum: 450,
    buyoutPlatinum: 450,
    startingPlatinum: null,
    quantity: 1,
    visible: true,
    modRank: 8,
    rerolls: 23,
    masteryLevel: 12,
    polarity: "madurai",
    minimalReputation: 0,
    isDirectSell: true,
    listedAt: null,
    updatedAt: null,
    note: null,
    stats: [
      attribute("critical_damage", "Critical Damage", 152.3, true),
      attribute("damage_vs_grineer", "Damage Vs Grineer", 1.45, true),
      attribute("range", "Range", 1.4, true),
      attribute("zoom", "Zoom", -31.4, false),
    ],
    listingUrl: `https://warframe.market/auction/${id}`,
    sourceType: "riven",
    ...extra,
  };
}

const FIXTURES = {
  sell: [
    order(SHOWN, "Baruuk Prime Systems Blueprint"),
    order(HIDDEN, "Boar Prime Receiver", { visible: false, platinum: 18 }),
    order(RANKED, "Primed Continuity", { modRank: 10, platinum: 95, quantity: 1 }),
  ],
  buy: [order(BUY, "Boar Prime Barrel", { orderType: "buy", platinum: 19 })],
  contracts: [
    contract(SHOWN_RIVEN, {}),
    contract(HIDDEN_RIVEN, {
      itemName: "Bramma Riven",
      weaponUrlName: "bramma",
      rivenSuffix: "croni-visican",
      visible: false,
      isDirectSell: false,
      platinum: 120,
    }),
  ],
};

test.describe("Market listings and their visibility (fixture mode)", () => {
  test.setTimeout(180_000);

  let harness: ElectronTestHarness;
  let page: Page;
  let fixtureDir: string;

  test.beforeAll(async () => {
    fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), "wfh-market-visibility-fx-"));
    const fixturePath = path.join(fixtureDir, "wfm-orders.json");
    fs.writeFileSync(fixturePath, JSON.stringify(FIXTURES));
    harness = await launchElectronTestHarness("wfh-market-visibility-", {
      env: { WFHELPER_WFM_FIXTURES: fixturePath },
    });
    page = harness.page;
    await setWindowSize(harness, 1280, 820);
    await openView(page, "market");
    await expect(page.locator(".order-row")).toHaveCount(3);
  });

  test.afterAll(async () => {
    try {
      await closeElectronTestHarness(harness);
    } finally {
      fs.rmSync(fixtureDir, { recursive: true, force: true });
    }
  });

  function rowOf(id: string): Locator {
    return page.locator(".order-row").filter({ has: page.locator(`[data-order-edit="${id}"]`) });
  }

  async function savedVisibility(side: "sell" | "buy", id: string): Promise<unknown> {
    const orders = (await page.evaluate(() => window.api.wfmGetOrders())) as Record<
      "sell" | "buy",
      Array<{ id: string; visible: boolean }>
    >;
    return orders[side].find((entry) => entry.id === id)?.visible;
  }

  test("every order lines up under the column headers", async () => {
    const offsets = await page.locator("[data-market-order-table]").evaluate((table) => {
      const [head, ...rows] = Array.from(table.querySelectorAll('[role="row"]'));
      const lefts = (row: Element) =>
        Array.from(row.children).map((cell) => cell.getBoundingClientRect().left);
      const expected = lefts(head);
      return rows.map((row) =>
        Math.max(...lefts(row).map((left, index) => Math.abs(left - expected[index]))),
      );
    });
    expect(offsets).toHaveLength(3);
    for (const offset of offsets) expect(offset).toBeLessThan(1);
    await page.screenshot({
      animations: "disabled",
      path: test.info().outputPath("market-orders.png"),
    });
  });

  test("the eye button hides and shows one sell order, without opening the panel", async () => {
    const eye = rowOf(SHOWN).locator("[data-order-visible]");
    await expect(eye).toHaveAttribute("title", "Visible on warframe.market. Click to hide.");

    await eye.click();
    await expect(eye).toHaveAttribute("data-order-visible", "false");
    await expect(eye).toHaveAttribute("title", "Invisible on warframe.market. Click to show.");
    expect(await savedVisibility("sell", SHOWN)).toBe(false);
    expect(await savedVisibility("sell", RANKED)).toBe(true);
    await expect(page.getByRole("heading", { name: "Market Listings" })).toHaveCount(0);

    await eye.click();
    await expect(eye).toHaveAttribute("data-order-visible", "true");
    expect(await savedVisibility("sell", SHOWN)).toBe(true);
  });

  test("switching visibility keeps a price that is not applied yet", async () => {
    const row = rowOf(HIDDEN);
    await row.getByRole("button", { name: "Increase price" }).click();
    await row.locator("[data-order-visible]").click();
    await expect(row.locator("[data-order-visible]")).toHaveAttribute("data-order-visible", "true");

    await expect(row.getByLabel("Listed price")).toHaveValue("19");
    await expect(row.getByRole("button", { name: "Apply changes" })).toBeVisible();
    await row.getByRole("button", { name: "Decrease price" }).click();
    await row.locator("[data-order-visible]").click();
    await expect(row.locator("[data-order-visible]")).toHaveAttribute(
      "data-order-visible",
      "false",
    );
  });

  test("buy orders have the same button", async () => {
    await page.locator('#content [data-tour-tab="buy"]').click();
    await rowOf(BUY).locator("[data-order-visible]").click();
    await expect(rowOf(BUY).locator('[data-order-visible="false"]')).toBeVisible();
    expect(await savedVisibility("buy", BUY)).toBe(false);
    await page.locator('#content [data-tour-tab="sell"]').click();
  });

  test("the name button opens the order book from the keyboard", async () => {
    await rowOf(RANKED).getByRole("button", { name: "Primed Continuity" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Market Listings" })).toBeVisible();
    await page.screenshot({
      animations: "disabled",
      path: test.info().outputPath("market-orders-panel.png"),
    });
  });

  test("riven cards show each rolled value and their visibility", async () => {
    await page.locator('#content [data-tour-tab="rivens"]').click();
    const card = page.locator(`[data-contract-card="${SHOWN_RIVEN}"]`);
    await expect(card.getByRole("button", { name: "Rubico Acri-satican" })).toBeVisible();
    await expect(card.locator("[data-contract-stat] strong")).toHaveText([
      "+152.3%",
      "x1.45",
      "+1.4",
      "−31.4%",
    ]);
    await expect(card).toContainText("Direct sale");
    await expect(card.locator("[data-contract-visible]")).toHaveText("Visible");

    const hidden = page.locator(`[data-contract-card="${HIDDEN_RIVEN}"]`);
    await expect(hidden.locator("[data-contract-visible]")).toHaveText("Invisible");
    await expect(hidden).toContainText("Auction");
    await page.screenshot({
      animations: "disabled",
      path: test.info().outputPath("market-rivens.png"),
    });
  });
});
