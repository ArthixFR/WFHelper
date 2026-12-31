import { expect, test, type Locator } from "@playwright/test";

import {
  DB_GET_RELIC_DATABASE,
  DB_GET_WFM_ITEMS,
  SNAPSHOT_CACHE_LOAD,
} from "../config/shared/ipcChannels";
import { WFM_PRICE_BASIS } from "../config/shared/wfmStats";
import {
  closeElectronTestHarness,
  evaluateInMain,
  launchElectronTestHarness,
  openView,
  setLayoutViewport,
  type ElectronTestHarness,
} from "./electronTestHarness";

const HOUR = 3_600_000;
const FRAME = "/Lotus/Types/Recipes/WarframeRecipes";
const WEAPON = "/Lotus/Types/Recipes/Weapons";
const PARTS = `${WEAPON}/WeaponParts`;
const MISC = "/Lotus/Types/Items/MiscItems";
const MOTE = "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier";
const KUVA_BRAMMA = "/Lotus/Weapons/Grineer/Bows/GrnBow/GrnBowWeapon";
const RELIC = "/Lotus/Types/Game/Projections/CardsFixtureBronze";

const weaponXp = (rank: number): number => 500 * rank * rank;
const frameXp = (rank: number): number => 1_000 * rank * rank;
const one = (...types: string[]) => types.map((ItemType) => ({ ItemType, ItemCount: 1 }));
const build = (ItemType: string, hours: number) => ({
  ItemType,
  CompletionDate: { $date: { $numberLong: String(Date.now() + hours * HOUR) } },
});

/** One real item per card state, so main's mastery maths and the shipped recipes
 *  decide what each card says rather than a hand-written payload. */
function inventory(): Record<string, unknown> {
  return {
    PlayerLevel: 5,
    Suits: [],
    LongGuns: [
      { ItemType: "/Lotus/Weapons/Tenno/Rifle/TennoAR", XP: weaponXp(12) },
      { ItemType: KUVA_BRAMMA, XP: weaponXp(8), Polarized: 2 },
      { ItemType: "/Lotus/Weapons/Grineer/KuvaLich/LongGuns/Kohm/KuvaKohm", XP: weaponXp(30) },
    ],
    OperatorAmps: [
      {
        ItemType: `${MOTE}/OperatorTrainingAmpWeapon`,
        XP: weaponXp(28),
        Features: 1,
        ModularParts: [`${MOTE}/SentAmpTrainingBarrel`],
      },
    ],
    XPInfo: [
      { ItemType: KUVA_BRAMMA, XP: weaponXp(32) },
      { ItemType: "/Lotus/Powersuits/Ninja/AshPrime", XP: frameXp(18) },
    ],
    PendingRecipes: [
      build(`${FRAME}/RhinoPrimeBlueprint`, -1),
      build(`${WEAPON}/PrimeNikanaBlueprint`, 6),
      build(`${FRAME}/ValkyrPrimeHelmetBlueprint`, -1),
      build(`${FRAME}/ValkyrPrimeSystemsBlueprint`, -1),
    ],
    Recipes: one(
      `${FRAME}/SarynPrimeBlueprint`,
      `${FRAME}/ValkyrPrimeBlueprint`,
      `${FRAME}/NovaPrimeBlueprint`,
      `${FRAME}/NovaPrimeChassisBlueprint`,
      `${FRAME}/NovaPrimeSystemsBlueprint`,
      `${FRAME}/MesaPrimeBlueprint`,
      `${WEAPON}/PrimeDualKamasBlueprint`,
      `${WEAPON}/SomaPrimeBlueprint`,
    ),
    MiscItems: [
      ...one(
        `${FRAME}/SarynPrimeChassisComponent`,
        `${FRAME}/SarynPrimeHelmetComponent`,
        `${FRAME}/SarynPrimeSystemsComponent`,
        `${FRAME}/ValkyrPrimeChassisComponent`,
        `${FRAME}/NovaPrimeHelmetComponent`,
        `${FRAME}/MesaPrimeChassisComponent`,
        `${PARTS}/ProteaSMGBarrel`,
        `${PARTS}/ProteaSMGReceiver`,
        `${PARTS}/PrimeDualKamasBlade`,
        `${PARTS}/SomaPrimeBarrel`,
      ),
      { ItemType: `${PARTS}/PrimeDualKamasHandle`, ItemCount: 2 },
      ...["OrokinCell", "AlloyPlate", "Neurode", "PolymerBundle", "Salvage"].map((name) => ({
        ItemType: `${MISC}/${name}`,
        ItemCount: 1_000,
      })),
    ],
    LevelKeys: [{ ItemType: RELIC, ItemCount: 6 }],
  };
}

function relicDb(): Record<string, unknown> {
  const reward = (name: string, uniqueName: string, chance: number) => ({
    name,
    uniqueName,
    chance,
    rarity: "Common",
    urlName: null,
    ducats: null,
  });
  return {
    groups: {
      "Lith T1": {
        key: "Lith T1",
        name: "Lith T1",
        tier: "Lith",
        code: "T1",
        imageUrl: null,
        qualities: {
          intact: {
            uniqueName: RELIC,
            rewards: [
              reward("Mesa Prime Neuroptics Blueprint", `${FRAME}/MesaPrimeHelmetBlueprint`, 25.33),
              reward("Mesa Prime Systems Blueprint", `${FRAME}/MesaPrimeSystemsBlueprint`, 25.33),
              reward("Dual Kamas Prime Blade", `${PARTS}/PrimeDualKamasBlade`, 2),
            ],
          },
        },
      },
    },
    byUniqueName: { [RELIC]: { groupKey: "Lith T1", quality: "intact" } },
  };
}

const MARKET_PRICES: Record<string, number> = {
  "soma prime": 80,
  "soma prime receiver": 25,
  "soma prime stock": 20,
  "prisma gorgon": 60,
  "ash prime": 60,
  "ash prime blueprint": 20,
  "ash prime chassis": 20,
  "ash prime neuroptics": 20,
  "ash prime systems": 25,
};
const slugOf = (name: string): string => name.replaceAll(" ", "_");

function prices(): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(MARKET_PRICES).map(([name, median]) => [
      slugOf(name),
      { status: "ok", median, timestamp: Date.now(), priceBasis: WFM_PRICE_BASIS },
    ]),
  );
}

function priceSnapshot(): Record<string, unknown> {
  return {
    version: 1,
    generatedAt: Date.now(),
    prices: prices(),
    meta: {},
    orderSummaries: {},
  };
}

function marketItems(): Record<string, unknown> {
  return Object.fromEntries(
    Object.keys(MARKET_PRICES).map((name) => [
      name,
      { id: slugOf(name), url_name: slugOf(name), item_name: name, thumb: "" },
    ]),
  );
}

test("each roadmap card leads with ownership and the next thing to do", async () => {
  test.setTimeout(240_000);
  let harness: ElectronTestHarness | undefined;
  try {
    harness = await launchElectronTestHarness("wfh-roadmap-cards-", {
      inventory: inventory(),
      userDataFiles: { "snapshot-cache.json": priceSnapshot() },
    });
    const { app, page } = harness;
    await evaluateInMain(
      app,
      ({ ipcMain }, stubs) => {
        for (const [channel, data] of stubs) {
          ipcMain.removeHandler(channel);
          ipcMain.handle(channel, () => data);
        }
      },
      [
        [DB_GET_RELIC_DATABASE, relicDb()],
        [DB_GET_WFM_ITEMS, marketItems()],
      ] as Array<[string, Record<string, unknown>]>,
    );
    await page.reload();
    await setLayoutViewport(page, 1440, 1100);
    await openView(page, "mastery");
    await page.locator('[data-tour-tab="roadmap"]').first().click();

    const roadmap = page.locator('[data-tour="mastery-roadmap"]');
    const card = (name: string): Locator =>
      roadmap.locator("[data-roadmap-card]").filter({ has: page.getByText(name, { exact: true }) });
    const expectCard = async (
      name: string,
      access: string,
      ownership: string,
      ...texts: Array<string | RegExp>
    ): Promise<void> => {
      await expect(card(name), name).toHaveAttribute("data-roadmap-card", access, {
        timeout: 30_000,
      });
      await expect(card(name).locator("[data-roadmap-ownership]")).toHaveAttribute(
        "data-roadmap-ownership",
        ownership,
      );
      for (const text of texts) await expect(card(name)).toContainText(text);
    };
    const partStates = (name: string): Promise<Array<string | null>> =>
      card(name)
        .locator("[data-part-state]")
        .evaluateAll((parts) => parts.map((part) => part.getAttribute("data-part-state")));
    const shoot = (name: string) =>
      page.screenshot({ path: test.info().outputPath(`${name}.png`), animations: "disabled" });

    await expectCard("Soma", "owned", "owned", "Level from 12 to 30", "Level 12/30");
    await expectCard("Kuva Bramma", "owned", "owned", "Level from 8 to 34", "Ranks 1 to 32");
    await expectCard("Kuva Kohm", "owned", "owned", "Polarize, then level to 40", "5 Formas");
    await expectCard("Mote Prism", "gild", "owned", "Gild, then level to 30");
    await expectCard("Rhino Prime", "claimable", "foundry", "Claim it", "Build finished");
    await expectCard("Nikana Prime", "building", "foundry", "Wait for the build", /5h 5\dm left/);
    await expectCard("Saryn Prime", "buildable", "missing", "Start the build", "5/5 parts");
    await expectCard("Valkyr Prime", "foundryParts", "missing", "Claim 2 parts in the Foundry");
    await expectCard("Nova Prime", "craftParts", "missing", "Craft 2 parts", "Chassis, Systems");
    await expectCard("Boltor", "marketBlueprint", "missing", "Buy the blueprint", /Credits/);
    await expectCard("Velox", "marketBlueprint", "missing", "Reach MR 8", "you are MR 5");
    await expect(card("Velox").locator("[data-roadmap-mr-locked]")).toHaveCount(1);
    expect(await partStates("Nova Prime")).toEqual([
      "owned",
      "owned",
      "owned",
      "blueprint",
      "blueprint",
    ]);
    await shoot("easy");

    await roadmap.locator('[data-tour-tab="relics"]').click();
    // Warframe parts drop as blueprints, weapon parts ready to use.
    await expectCard("Mesa Prime", "relics", "missing", "Get 2 blueprints", "then craft them");
    await expectCard("Mesa Prime", "relics", "missing", "Needed as blueprint: Neuroptics, Systems");
    await expectCard("Dual Kamas Prime", "relics", "missing", "Get 1 part", "Needed: Blade 1/2");
    await shoot("relics");

    await roadmap.locator('[data-tour-tab="platinum"]').click();
    await expectCard("Soma Prime", "platinum", "missing", "Buy 2 parts from players", "45p");
    await expectCard("Prisma Gorgon", "platinum", "missing", "Buy the item from a player", "60p");
    await expectCard("Ash Prime", "platinum", "missing", "Buy the full set", "Ranks 1 to 18");
    await shoot("platinum");
    expect(await roadmap.innerText()).not.toMatch(/mastery\.roadmap\.|\*|\{\w+\}/);

    await page.evaluate(() => localStorage.setItem("app-language", "fr"));
    await page.reload();
    await openView(page, "mastery");
    await expect(card("Soma Prime")).toBeVisible({
      timeout: 60_000,
    });
    await shoot("platinum-fr");
    await roadmap.locator('[data-tour-tab="relics"]').click();
    await expectCard("Mesa Prime", "relics", "missing", "Obtenir 2 schémas dans vos reliques");
    await shoot("relics-fr");
    await roadmap.locator('[data-tour-tab="easy"]').click();
    await expect(roadmap.locator('[data-roadmap-card="gild"]')).toContainText(
      "Polir, puis monter au niveau 30",
    );
    await shoot("easy-fr");

    await setLayoutViewport(page, 900, 1100);
    // The text column must stop before the reward column, whatever the width.
    const collisions = await roadmap.locator("[data-roadmap-card]").evaluateAll(
      (cards) =>
        cards.filter((entry) => {
          const reward = entry.lastElementChild?.getBoundingClientRect().left ?? 0;
          return Array.from(
            entry.querySelectorAll("[data-roadmap-todo], [data-roadmap-progress]"),
          ).some((text) => text.getBoundingClientRect().right > reward);
        }).length,
    );
    expect(collisions).toBe(0);
    await shoot("easy-fr-900");
  } finally {
    await closeElectronTestHarness(harness);
  }
});

test("the platinum list fills when the prices land after the view opened", async () => {
  test.setTimeout(180_000);
  let harness: ElectronTestHarness | undefined;
  try {
    harness = await launchElectronTestHarness("wfh-roadmap-late-prices-", {
      inventory: inventory(),
    });
    const { app, page } = harness;
    await evaluateInMain(
      app,
      ({ ipcMain }, stubs) => {
        ipcMain.removeHandler(stubs.itemsChannel);
        ipcMain.handle(stubs.itemsChannel, () => stubs.items);
        ipcMain.removeHandler(stubs.snapshotChannel);
        const released = new Promise<void>((resolve) => {
          ipcMain.once("test:release-prices", () => resolve());
        });
        ipcMain.handle(stubs.snapshotChannel, async () => {
          await released;
          return stubs.snapshot;
        });
      },
      {
        itemsChannel: DB_GET_WFM_ITEMS,
        items: marketItems(),
        snapshotChannel: SNAPSHOT_CACHE_LOAD,
        snapshot: priceSnapshot(),
      },
    );
    await page.reload();
    await setLayoutViewport(page, 1440, 1100);
    await openView(page, "mastery");
    await page.locator('[data-tour-tab="roadmap"]').first().click();
    const roadmap = page.locator('[data-tour="mastery-roadmap"]');
    await expect(roadmap.locator('[data-roadmap-card="owned"]').first()).toBeVisible({
      timeout: 60_000,
    });
    await roadmap.locator('[data-tour-tab="platinum"]').click();
    const platinum = roadmap.locator('[data-roadmap-card="platinum"]');
    await expect(platinum).toHaveCount(0);

    await evaluateInMain(app, ({ ipcMain }) => ipcMain.emit("test:release-prices"), undefined);
    await expect(platinum.filter({ hasText: "Soma Prime" })).toBeVisible({ timeout: 30_000 });
  } finally {
    await closeElectronTestHarness(harness);
  }
});
