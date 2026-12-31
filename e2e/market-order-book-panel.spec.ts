import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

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

const MAXED = fixtureId(1);
const UNRANKED = fixtureId(2);
const BUY = fixtureId(11);

function order(id: string, extra: Record<string, unknown>) {
  return {
    id,
    orderType: "sell",
    platinum: 95,
    quantity: 1,
    visible: true,
    modRank: 10,
    itemId: "primed-continuity",
    itemName: "Primed Continuity",
    itemUrlName: "primed_continuity",
    itemThumb: null,
    ...extra,
  };
}

const FIXTURES = {
  sell: [
    order(MAXED, {}),
    order(UNRANKED, { modRank: 0, platinum: 20, quantity: 3, visible: false }),
  ],
  buy: [
    order(BUY, {
      orderType: "buy",
      platinum: 40,
      itemId: "boar-barrel",
      itemName: "Boar Prime Barrel",
      itemUrlName: "boar_prime_barrel",
      modRank: null,
    }),
  ],
  contracts: [],
};

type BookRow = [user: string, type: "sell" | "buy", platinum: number, status: string];

// "E2E Tester" is the fixture account, so its own listing must not count as a rival.
const MOD_BOOK: BookRow[] = [
  ["LisetBlue", "sell", 85, "ingame"],
  ["KubrowGrey", "sell", 88, "online"],
  ["DojoSleeper", "sell", 60, "offline"],
  ["E2E Tester", "sell", 95, "ingame"],
  ["RailjackRed", "sell", 99, "ingame"],
  ["RelicHunter", "buy", 50, "ingame"],
  ["AyaCollector", "buy", 45, "online"],
];

async function stubOrderBook(page: Page): Promise<void> {
  await page.addInitScript((modBook) => {
    const original = window.fetch;
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!url.includes("/orders/item/")) return original(input, init);
      const ranked = url.includes("primed_continuity");
      const data = modBook.flatMap(([ingameName, type, platinum, status]) =>
        (ranked ? [10, 0] : [null]).map((rank) => ({
          type,
          platinum,
          quantity: 1,
          visible: true,
          ...(rank == null ? {} : { rank }),
          user: { ingameName, status },
        })),
      );
      return new Response(JSON.stringify({ data }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };
    const copied: string[] = [];
    Object.assign(window, { copiedWhispers: copied });
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: (text: string) => {
          copied.push(text);
          return Promise.resolve();
        },
      },
    });
  }, MOD_BOOK);
}

test.describe("Market order book panel (fixture mode)", () => {
  test.setTimeout(180_000);

  let harness: ElectronTestHarness;
  let page: Page;
  let fixtureDir: string;

  test.beforeAll(async () => {
    fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), "wfh-order-book-fx-"));
    const fixturePath = path.join(fixtureDir, "wfm-orders.json");
    fs.writeFileSync(fixturePath, JSON.stringify(FIXTURES));
    harness = await launchElectronTestHarness("wfh-order-book-", {
      env: { WFHELPER_WFM_FIXTURES: fixturePath },
      onPage: stubOrderBook,
    });
    page = harness.page;
    await setWindowSize(harness, 1280, 820);
    await openView(page, "market");
    await expect(page.locator(".order-row")).toHaveCount(2);
  });

  test.afterAll(async () => {
    try {
      await closeElectronTestHarness(harness);
    } finally {
      fs.rmSync(fixtureDir, { recursive: true, force: true });
    }
  });

  const panel = () => page.locator("[data-orderbook-panel]");
  const rowOf = (id: string) =>
    page.locator(".order-row").filter({ has: page.locator(`[data-order-edit="${id}"]`) });
  /** Everyone in the list from top to bottom, the user's own row as "me". */
  const listed = () =>
    panel()
      .locator("[data-orderbook-row], [data-orderbook-own-row]")
      .evaluateAll((rows) => rows.map((row) => row.getAttribute("data-orderbook-row") ?? "me"));

  test("the user's order sits at its place among the online sellers", async () => {
    await rowOf(MAXED).getByRole("button", { name: "Primed Continuity" }).click();
    await expect(panel().locator('[data-orderbook-side="sell"] [data-orderbook-best]')).toHaveText(
      "85",
    );
    expect(await listed()).toEqual(["LisetBlue", "KubrowGrey", "me", "RailjackRed"]);
    await expect(panel().locator("[data-orderbook-own-standing]")).toHaveText("Cheaper sellers: 2");
    await expect(panel().locator('[data-orderbook-hidden="1"]')).toBeVisible();
    // An order already covers this side, so there is nothing to post.
    await expect(panel().locator("[data-orderbook-post]")).toHaveCount(0);
    await page.screenshot({
      animations: "disabled",
      path: test.info().outputPath("order-book-own-price.png"),
    });
  });

  test("showing offline sellers moves the user's place and the price to match", async () => {
    await panel().getByLabel("Online/In-game only").uncheck();
    await expect(panel().locator("[data-orderbook-own-standing]")).toHaveText("Cheaper sellers: 3");
    await expect(panel().getByRole("button", { name: "Match 60" })).toBeVisible();
    await panel().getByLabel("Online/In-game only").check();
  });

  test("matching the cheapest seller changes that order alone", async () => {
    await panel().getByRole("button", { name: "Match 85" }).click();
    await expect(panel().locator('[data-orderbook-own-price="85"]')).toBeVisible();
    await expect(panel().locator("[data-orderbook-own-standing]")).toHaveText(
      "You have the best price",
    );
    await expect(panel().getByRole("button", { name: "Match 85" })).toHaveCount(0);
    await expect(panel().getByRole("button", { name: "Set to 84" })).toBeVisible();
    await expect(rowOf(MAXED).getByLabel("Listed price")).toHaveValue("85");
    const saved = (await page.evaluate(() => window.api.wfmGetOrders())) as {
      sell: Array<{ id: string; platinum: number; quantity: number; visible: boolean }>;
    };
    expect(saved.sell.find((entry) => entry.id === MAXED)).toMatchObject({
      platinum: 85,
      quantity: 1,
      visible: true,
    });
    expect(saved.sell.find((entry) => entry.id === UNRANKED)).toMatchObject({ platinum: 20 });
  });

  test("each listing of one item opens with its own rank and price", async () => {
    await rowOf(UNRANKED).getByRole("button", { name: "Primed Continuity" }).click();
    await expect(panel().getByLabel("Rank view")).toHaveValue("0");
    await expect(panel().locator('[data-orderbook-own-price="20"]')).toBeVisible();
    await expect(panel().locator("[data-orderbook-own-row]")).toContainText("Invisible");

    // No order at rank 5: the panel falls back to offering a new one.
    await panel().getByLabel("Rank view").selectOption("5");
    await expect(panel().locator("[data-orderbook-own-price]")).toHaveCount(0);
  });

  test("the buyers tab lists offers, copies a whisper and can post a buy order", async () => {
    await rowOf(MAXED).getByRole("button", { name: "Primed Continuity" }).click();
    await panel().locator('[data-orderbook-side="buy"]').click();
    expect(await listed()).toEqual(["RelicHunter", "AyaCollector"]);
    await expect(panel().locator('[data-orderbook-post="buy"]')).toBeVisible();

    const buyer = panel().locator('[data-orderbook-row="RelicHunter"]');
    await buyer.getByRole("button", { name: "Whisper" }).click();
    await expect(buyer.getByRole("button", { name: "Whisper copied." })).toBeVisible();
    const whispers = await page.evaluate(
      () => (window as typeof window & { copiedWhispers: string[] }).copiedWhispers,
    );
    expect(whispers).toHaveLength(1);
    expect(whispers[0]).toContain("RelicHunter");
    expect(whispers[0]).toContain("Primed Continuity (Rank 10)");
  });

  test("a buy order opens on the buyers and is compared with the highest offer", async () => {
    await page.locator('#content [data-tour-tab="buy"]').click();
    await rowOf(BUY).getByRole("button", { name: "Boar Prime Barrel" }).click();
    await expect(panel().locator('[data-orderbook-side="buy"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(panel().locator("[data-orderbook-own-standing]")).toHaveText(
      "Buyers offering more: 2",
    );
    await expect(panel().getByRole("button", { name: "Match 50" })).toBeVisible();
    await expect(panel().getByRole("button", { name: "Set to 51" })).toBeVisible();
  });
});
