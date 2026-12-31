import { expect, test } from "@playwright/test";

import {
  closeElectronTestHarness,
  launchElectronTestHarness,
  openView,
  setLayoutViewport,
  type ElectronTestHarness,
} from "./electronTestHarness";

const FRAME = "/Lotus/Types/Recipes/WarframeRecipes/MesaPrime";
const RIFLE = "/Lotus/Types/Recipes/Weapons/WeaponParts/SomaPrime";
const MESA_PRIME = "/Lotus/Powersuits/Cowgirl/MesaPrime";
const SOMA_PRIME = "/Lotus/Weapons/Tenno/LongGuns/PrimeSoma/PrimeSomaRifle";
const HINT = "Missing, comes as a blueprint to craft";

const one = (...types: string[]) => types.map((ItemType) => ({ ItemType, ItemCount: 1 }));

// Mesa Prime holds one part of each kind: Chassis built, Neuroptics as a blueprint,
// Systems missing. Soma Prime lacks two parts that never exist as blueprints.
const inventory = {
  Suits: [],
  Recipes: one(
    `${FRAME}Blueprint`,
    `${FRAME}HelmetBlueprint`,
    "/Lotus/Types/Recipes/Weapons/SomaPrimeBlueprint",
  ),
  MiscItems: one(`${FRAME}ChassisComponent`, `${RIFLE}Barrel`),
};

test("a missing part says when it is obtained as a blueprint", async () => {
  test.setTimeout(240_000);
  let harness: ElectronTestHarness | undefined;
  try {
    harness = await launchElectronTestHarness("wfh-part-blueprints-", {
      inventory,
      storage: { "mastery.pinnedItems": JSON.stringify([MESA_PRIME, SOMA_PRIME]) },
    });
    const { page } = harness;
    await setLayoutViewport(page, 1440, 1000);
    const content = page.locator("#content .view.active");
    const shoot = (name: string) =>
      page.screenshot({ path: test.info().outputPath(`${name}.png`), animations: "disabled" });

    await openView(page, "foundry");
    const ingredient = (uniqueName: string) =>
      content.locator(`[data-ingredient="${uniqueName}"]`).first();
    await expect(ingredient(`${FRAME}SystemsComponent`)).toBeVisible({ timeout: 60_000 });
    const mark = "[data-needs-blueprint]";
    await expect(ingredient(`${FRAME}SystemsComponent`).locator(mark)).toHaveAttribute(
      "title",
      HINT,
    );
    await expect(ingredient(`${FRAME}HelmetComponent`).locator(mark)).toHaveCount(0);
    await expect(ingredient(`${FRAME}ChassisComponent`).locator(mark)).toHaveCount(0);
    await expect(ingredient(`${RIFLE}Stock`).locator(mark)).toHaveCount(0);
    await shoot("foundry");

    await openView(page, "mastery");
    await content.locator('[data-tour-tab="planned"]').first().click();
    const planned = (uniqueName: string) => content.locator(`[data-planner-row="${uniqueName}"]`);
    await expect(planned(MESA_PRIME).locator(mark)).toHaveCount(1);
    await expect(
      planned(MESA_PRIME)
        .locator('[data-part-state="missing"]')
        .filter({ has: page.locator(mark) }),
    ).toContainText("Systems");
    await expect(planned(SOMA_PRIME).locator('[data-part-state="missing"]')).toHaveCount(2);
    await expect(planned(SOMA_PRIME).locator(mark)).toHaveCount(0);
    await shoot("planned");

    await content.locator('[data-tour-tab="collection"]').first().click();
    await content.locator("[data-search-focus]").first().fill("Mesa Prime");
    const card = content
      .locator(".item-card")
      .filter({ has: page.getByText("Mesa Prime", { exact: true }) });
    await expect(card.locator('[data-part-state="missing"]').first()).toBeVisible({
      timeout: 30_000,
    });
    const titles = await card
      .locator("[data-part-state]")
      .evaluateAll((dots) => dots.map((dot) => dot.getAttribute("title") ?? ""));
    expect(titles.filter((title) => title.endsWith(HINT))).toHaveLength(1);
    expect(titles.find((title) => title.endsWith(HINT))).toContain("Systems");

    await card.click();
    const rows = page.locator(".detail-components button");
    await expect(rows.filter({ hasText: "Systems" }).locator(mark)).toHaveText("Blueprint");
    await expect(page.locator(".detail-components").locator(mark)).toHaveCount(1);
    await rows.filter({ hasText: "Systems" }).click();
    await expect(page.locator(".detail-panel").getByText(HINT)).toBeVisible();
    await shoot("detail");
    await rows.filter({ hasText: "Neuroptics" }).click();
    await expect(page.locator(".detail-panel").getByText(HINT)).toHaveCount(0);
  } finally {
    await closeElectronTestHarness(harness);
  }
});
