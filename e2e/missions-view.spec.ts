import { test, expect, type ElectronApplication, type Page } from "@playwright/test";

import { MISSION_REWARDS_PAGE, MISSION_REWARDS_UPDATED } from "../config/shared/ipcChannels";
import {
  MISSION_REWARDS_RECENT_LIMIT,
  type MissionGroupRun,
} from "../config/shared/missionRewardsTypes";
import type { MissionRunStats } from "../config/shared/missionStatsTypes";
import {
  closeElectronTestHarness,
  evaluateInMain,
  launchElectronTestHarness,
  openView,
  type ElectronTestHarness,
} from "./electronTestHarness";

const PERIOD_KEY = "wf_missions_period";
const LAYOUT_KEY = "wf_layout_v1";
const WIDGET = '[data-widget="widget.lastMission"]';
const FORMA_BP = "/Lotus/Types/Recipes/Components/FormaBlueprint";
const PLASTIDS = "/Lotus/Types/Items/MiscItems/Plastids";
const OROKIN_CELL = "/Lotus/Types/Items/MiscItems/OrokinCell";

// The renderer clock stays at local noon, so the periods hold the same missions whatever
// the wall clock says; main filters only by the period start the renderer sends.
const NOW = new Date().setHours(12, 0, 0, 0);
const MIDNIGHT = new Date(NOW).setHours(0, 0, 0, 0);
const MINUTE = 60_000;
const DAY = 86_400_000;

interface SeedSummary {
  id: string;
  endedAt: number;
  readAt: number;
  missionCount: number;
  missionType: string;
  node?: string;
  items: { uniqueName: string; count: number }[];
  credits: number;
  endo: number;
  baselineAt?: number;
  stats?: MissionRunStats;
  runs?: MissionGroupRun[];
}

function seed(id: string, endedAt: number, missionType: string, cells: number): SeedSummary {
  return {
    id,
    endedAt,
    readAt: endedAt + 20_000,
    missionCount: 1,
    missionType,
    items: [
      { uniqueName: PLASTIDS, count: 10 },
      ...(cells > 0 ? [{ uniqueName: OROKIN_CELL, count: cells }] : []),
    ],
    credits: 1_000,
    endo: 10,
  };
}

const DEFENSE_STATS: MissionRunStats = {
  durationSec: 92,
  kills: 115,
  curve: {
    fromSec: 0,
    toSec: 92,
    bucketSec: 5,
    kills: [0, 0, 0, 0, 3, 26, 4, 2, 1, 0, 16, 17, 2, 4, 0, 16, 16, 6, 2],
  },
  waves: [
    { index: 1, durationSec: 23.2, kills: 36 },
    { index: 2, durationSec: 19.9, kills: 39 },
    { index: 3, durationSec: 16.7, kills: 40 },
  ],
  steps: [],
  objectives: [{ key: "waves", count: 3 }],
  relics: [],
};
const CLIENT_STATS: MissionRunStats = {
  durationSec: 74.5,
  kills: null,
  curve: null,
  waves: [],
  steps: [
    { key: "vault", atSec: 14.4, index: 1 },
    { key: "vault-alarm", atSec: 24.7, index: 2 },
  ],
  objectives: [],
  relics: [],
};
const ROUND_STATS: MissionRunStats = {
  ...CLIENT_STATS,
  durationSec: 350,
  waves: [119.1, 98.1, 70.9].map((durationSec, i) => ({ index: i + 1, durationSec, kills: null })),
  steps: [],
  objectives: [
    { key: "rounds", count: 3 },
    { key: "conduits", count: 11 },
  ],
  relics: [
    {
      item: "/Lotus/Types/Recipes/WarframeRecipes/CitrinePrimeChassisBlueprint",
      openedAfterSec: 88.8,
    },
    { item: null, openedAfterSec: null },
  ],
};

const ROTATION_STATS: MissionRunStats = {
  ...ROUND_STATS,
  objectives: [{ key: "rotations", count: 3 }],
  relics: [],
};

const ZONE_STATS: MissionRunStats = {
  ...DEFENSE_STATS,
  durationSec: 490,
  kills: 1_591,
  curve: {
    fromSec: 0,
    toSec: 487,
    bucketSec: 45,
    kills: [59, 123, 178, 140, 128, 96, 88, 87, 236, 252, 204],
  },
  objectives: [{ key: "zones", count: 3 }],
  waves: [
    { index: 1, startSec: 1.6, durationSec: 151.7, kills: 460 },
    { index: 2, startSec: 170.4, durationSec: 151.8, kills: 350 },
    { index: 3, startSec: 335.8, durationSec: 151.7, kills: 760 },
  ],
};

// A batch of two missions that ended just before today, one that brought nothing and
// one with only credits and endo.
const WEEK_OVERRIDES: Record<number, Partial<SeedSummary>> = {
  0: {
    missionCount: 2,
    endedAt: MIDNIGHT - MINUTE,
    readAt: MIDNIGHT - MINUTE + 20_000,
    runs: [
      { missionType: "MT_DEFENSE", endedAt: MIDNIGHT - 5 * MINUTE, stats: DEFENSE_STATS },
      { missionType: "MT_INTEL", endedAt: MIDNIGHT - MINUTE, stats: CLIENT_STATS },
    ],
  },
  1: { items: [], credits: 0, endo: 0 },
  2: { items: [] },
  3: { stats: { ...ROTATION_STATS, waves: ROTATION_STATS.waves.slice(0, 1) } },
  4: { stats: ROUND_STATS, missionType: "MT_ARTIFACT" },
  // Hosted by a friend, whose app sent the figures.
  5: {
    stats: {
      ...DEFENSE_STATS,
      waves: [...DEFENSE_STATS.waves, ...DEFENSE_STATS.waves],
      sharedBy: "bossip",
    },
  },
  6: { stats: CLIENT_STATS, missionType: "MT_INTEL" },
  7: { stats: ROTATION_STATS },
};

// Newest first: 2 today, 8 this week, 50 older.
const SUMMARIES: SeedSummary[] = [
  {
    ...seed("newest", NOW - MINUTE, "MT_SURVIVAL", 0),
    node: "SolNode25",
    items: [
      { uniqueName: FORMA_BP, count: 1 },
      { uniqueName: PLASTIDS, count: 240 },
    ],
    credits: 12_345,
    endo: 400,
    baselineAt: NOW - 30 * MINUTE,
  },
  { ...seed("today-2", NOW - 5 * MINUTE, "MT_DEFENSE", 3), stats: DEFENSE_STATS },
  ...Array.from({ length: 8 }, (_, i) => ({
    ...seed(`week-${i}`, NOW - (2 + (i % 4)) * DAY, i % 2 ? "MT_DEFENSE" : "MT_SURVIVAL", 0),
    ...WEEK_OVERRIDES[i],
  })),
  ...Array.from({ length: 50 }, (_, i) => ({
    ...seed(`old-${i}`, NOW - (40 + i) * DAY, "MT_EXTERMINATION", i === 0 ? 1 : 0),
    ...(i === 1 ? { stats: ZONE_STATS } : {}),
    ...(i === 2 ? { stats: DEFENSE_STATS, missionType: "MT_RAILJACK" } : {}),
  })),
];

// Hits far past the cap, on the newest mission: the last column has to fit the multiple.
const CAP = 2_147_483_647;
const cappedHit = (sourceLabel: string, base: number, player = "Me") => ({
  at: NOW - 2 * MINUTE,
  base,
  exact: base > CAP,
  damageType: base > CAP ? "electricity" : null,
  sourceLabel,
  sourceType: null,
  player,
  mine: player === "Me",
  ...(player === "bossip" ? { sharedBy: "bossip" } : {}),
});
/** A long survival: 655 hits listed, and 10 an older version would have left out. */
const CAPPED_HITS = [
  cappedHit("Tazicor", 687_581e15),
  ...Array.from({ length: 249 }, (_, i) => cappedHit("Tazicor", 3e12 + i * 1e10)),
  { ...cappedHit("Tazicor", CAP), times: 109 },
  ...Array.from({ length: 25 }, (_, i) => cappedHit("Nautilus Prime", 3e10 + i * 1e9)),
  { ...cappedHit("Nautilus Prime", CAP), times: 69 },
  ...Array.from({ length: 20 }, (_, i) => cappedHit("Torid", 561e15 / (i + 1), "bossip")),
  { ...cappedHit("Torid", CAP, "bossip"), times: 64 },
  { ...cappedHit("Laetum", CAP), times: 72 },
  { ...cappedHit("Banshee Prime", CAP), times: 16 },
  { ...cappedHit("Felarx", CAP), times: 14 },
  { ...cappedHit("Laetum", CAP, "bossip"), times: 8 },
  cappedHit("Operator Amp", 487e9),
  cappedHit("Operator Amp", 5e9),
  { ...cappedHit("Huras Kubrow", CAP, "bossip"), times: 6 },
];

const DAMAGE_CAP_HISTORY = {
  version: 1,
  missions: [
    {
      id: "capped",
      startedAt: NOW - 30 * MINUTE,
      endedAt: NOW - MINUTE,
      node: "SolNode25",
      nodeLabel: null,
      missionName: null,
      count: 665,
      maxBase: 687_581e15,
      hits: CAPPED_HITS,
    },
  ],
};

/** mission-history.json: oldest first, items as [name index, count] pairs. */
function historyFile(summaries: SeedSummary[]) {
  const names: string[] = [];
  const missions = [...summaries].reverse().map(({ items, ...fields }) => ({
    ...fields,
    items: items.flatMap(({ uniqueName, count }) => {
      if (!names.includes(uniqueName)) names.push(uniqueName);
      return [names.indexOf(uniqueName), count];
    }),
  }));
  return { version: 2, names, missions };
}

interface MissionPageGate {
  hold: boolean;
  held: (() => void)[];
}

type GateScope = typeof globalThis & { missionPageGate?: MissionPageGate };

/** Serves mission pages from the loaded history, held while `hold` is set. */
async function holdMissionPages(app: ElectronApplication, hold: boolean): Promise<void> {
  await evaluateInMain(
    app,
    ({ app: electronApp, ipcMain }, arg) => {
      const scope = globalThis as GateScope;
      let gate = scope.missionPageGate;
      if (!gate) {
        const installed: MissionPageGate = { hold: false, held: [] };
        const services = `${electronApp.getAppPath()}/.electron-build/services`;
        const history = process.mainModule!.require(
          `${services}/missionRewardsHistory`,
        ) as typeof import("../services/missionRewardsHistory");
        const rewards = process.mainModule!.require(
          `${services}/missionRewards`,
        ) as typeof import("../services/missionRewards");
        ipcMain.removeHandler(arg.channel);
        ipcMain.handle(arg.channel, async (_event, raw: unknown) => {
          if (installed.hold) await new Promise<void>((resolve) => installed.held.push(resolve));
          const query = history.normalizeMissionRewardsQuery(raw);
          return query ? { ...history.queryHistory(query), status: rewards.getStatus() } : null;
        });
        gate = scope.missionPageGate = installed;
      }
      for (const release of gate.held.splice(0)) release();
      gate.hold = arg.hold;
    },
    { channel: MISSION_REWARDS_PAGE, hold },
  );
}

function heldMissionPages(app: ElectronApplication): Promise<number> {
  return evaluateInMain(app, () => (globalThis as GateScope).missionPageGate?.held.length ?? 0);
}

async function releaseMissionPage(app: ElectronApplication, index: number): Promise<void> {
  await evaluateInMain(
    app,
    (_electron, at) => {
      const release = (globalThis as GateScope).missionPageGate?.held[at];
      if (!release) throw new Error(`no held mission page ${at}`);
      release();
    },
    index,
  );
}

async function announceMissionRewards(app: ElectronApplication): Promise<void> {
  await evaluateInMain(
    app,
    ({ app: electronApp, BrowserWindow }, channel) => {
      const rewards = process.mainModule!.require(
        `${electronApp.getAppPath()}/.electron-build/services/missionRewards`,
      ) as typeof import("../services/missionRewards");
      const payload = { summaries: rewards.getHistory(), status: rewards.getStatus() };
      for (const window of BrowserWindow.getAllWindows()) window.webContents.send(channel, payload);
    },
    MISSION_REWARDS_UPDATED,
  );
}

// Every dashboard section that existed before the mission widget, in the stored shape.
const SAVED_SECTIONS = [
  "cycles",
  "fissures",
  "foundryReady",
  "marketAlerts",
  "goals",
  "baro",
  "inventoryValue",
  "tradeSummary",
  "recentRuns",
].map((name) => ({
  id: `dashboard.${name}`,
  span: name === "recentRuns" ? "full" : 1,
  hidden: false,
  collapsed: false,
}));

test.describe("Missions view", () => {
  test.setTimeout(180_000);

  let harness: ElectronTestHarness;
  let page: Page;

  test.beforeAll(async () => {
    harness = await launchElectronTestHarness("wfh-missions-view-e2e-", {
      userDataFiles: {
        "mission-history.json": historyFile(SUMMARIES),
        "damage-cap-history.json": DAMAGE_CAP_HISTORY,
        "overlay-settings.json": { missionTrackingEnabled: true },
      },
      onPage: (page) => page.clock.setFixedTime(NOW),
    });
    page = harness.page;
  });

  test.afterAll(async () => {
    await closeElectronTestHarness(harness);
  });

  async function openMissions(): Promise<void> {
    await page.evaluate((key) => localStorage.setItem(key, "all"), PERIOD_KEY);
    await page.reload();
    await expect(page.locator("#sidebar")).toBeVisible({ timeout: 90_000 });
    await openView(page, "missions");
    await expect(page.locator("[data-missions-view]")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("[data-missions-list]")).toBeVisible({ timeout: 30_000 });
  }

  async function openDashboard(): Promise<void> {
    await page.reload();
    await expect(page.locator("#sidebar")).toBeVisible({ timeout: 90_000 });
    await openView(page, "dashboard");
    await expect(page.locator('[data-layout-grid="dashboard"]')).toBeVisible({ timeout: 30_000 });
  }

  function missionsTile(): ReturnType<Page["locator"]> {
    return page.locator('[data-missions-totals] [data-reward-total="missions"] dd');
  }

  test("shows the latest mission and the recorded history", async () => {
    await openMissions();
    const latest = page.locator("[data-missions-latest]");
    await expect(latest).toHaveAttribute("data-missions-latest", "newest");
    await expect(latest.locator("[data-reward-row]")).toHaveCount(2);
    await expect(latest.locator('[data-reward-total="credits"] dd')).toHaveText("12,345");
    await expect(latest.locator("[data-mission-baseline]")).toContainText(
      "Compared with your inventory from",
    );
    await expect(latest.locator("[data-reward-list-header]")).toBeVisible();
    await expect(page.locator("[data-missions-recorded]")).toHaveAttribute(
      "data-missions-recorded",
      "60",
    );
    await expect(page.locator("[data-missions-today]")).toHaveAttribute("data-missions-today", "2");
    // The tile counts missions, so the batch of two adds one over the 60 records.
    await expect(missionsTile()).toHaveText("61");
    await expect(page.locator("[data-mission-entry]")).toHaveCount(50);
    await page.screenshot({ path: test.info().outputPath("missions-all.png") });
  });

  test("lists every capped hit by weapon, a far one in full", async () => {
    await openMissions();
    const latest = page.locator("[data-missions-latest] [data-mission-damage-cap]");
    await expect(latest).toContainText("665 capped hits");
    const weapons = latest.locator("[data-damage-cap-weapon]");
    await expect(weapons).toHaveCount(5);
    await expect(latest.locator("[data-damage-cap-count]")).toHaveText([
      "359",
      "94",
      "84",
      "72",
      "16",
      "30",
    ]);
    await expect(latest.locator("[data-damage-cap-player]")).toHaveText(["bossip"]);
    await expect(latest.locator("[data-shared-by]")).toHaveCount(1);
    await expect(latest.locator("[data-damage-cap-unlisted]")).toContainText("10 more hits");
    await latest.scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath("missions-damage-cap.png") });

    // The multiple is a tooltip on every amount, the record included.
    const multiple = "×320,179,853,737 the damage cap";
    const record = weapons.first().locator("[data-damage-cap-amount]").first();
    await expect(record).toHaveText("687,581,000T");
    await expect(record).toHaveAttribute("title", multiple);
    await expect(latest.getByText("Record 687,581,000T")).toHaveAttribute("title", multiple);
    expect(await record.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

    // A weapon opens on all of its hits.
    await weapons.first().locator("[data-damage-cap-toggle]").click();
    const hits = weapons.first().locator("[data-damage-cap-hits] > li");
    await expect(hits).toHaveCount(201);
    await expect(hits.last().locator("[data-damage-cap-past]")).toHaveText("×109");
    await weapons.first().locator("[data-damage-cap-more]").click();
    await expect(hits).toHaveCount(251);
    await expect(weapons.first().locator("[data-damage-cap-more]")).toHaveCount(0);
    await latest.locator("[data-damage-cap-others] [data-damage-cap-toggle]").click();
    await expect(weapons).toHaveCount(9);
    await latest.scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath("missions-damage-cap-open.png") });

    // The period list reads the same, each hit with its mission.
    const toggle = page.locator("[data-missions-capped-toggle]");
    await expect(toggle).toHaveText("Capped hits (665)");
    await toggle.click();
    await expect(page.locator("[data-damage-cap-weapons]")).toHaveCount(2);
  });

  test("shows a hosted mission's pace and only the time of a joined one", async () => {
    await openMissions();
    await expect(page.locator("[data-missions-latest] [data-mission-stats]")).toHaveCount(0);

    await page.locator('[data-mission-toggle="today-2"]').click();
    const hosted = page.locator('[data-mission-detail="today-2"]');
    await expect(hosted.locator('[data-mission-stat="duration"] dd')).toHaveText("1:32");
    await expect(hosted.locator('[data-mission-stat="kills"] dd')).toHaveText("≈ 115");
    await expect(hosted.locator('[data-mission-stat="waves"]')).toContainText("Waves cleared");
    await expect(hosted.locator("[data-mission-relics]")).toHaveCount(0);
    await expect(hosted.locator('[data-mission-stat="kpm"] dd')).toHaveText("≈ 75");
    await expect(hosted.locator('[data-mission-stat="slowest-wave"] dd')).toHaveText("23.2 s");
    const waves = hosted.locator("[data-mission-line]").nth(1);
    await expect(waves.locator("[data-chart-point]")).toHaveCount(3);
    await waves.locator("[data-chart-point]").nth(1).hover();
    await expect(page.locator("[data-chart-tooltip]")).toHaveText("Wave 2: 19.9 s, 39 kills");
    await hosted.scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath("mission-stats.png") });

    await page.locator('[data-mission-toggle="week-6"]').click();
    const joined = page.locator('[data-mission-detail="week-6"]');
    await expect(joined.locator("[data-mission-stat]")).toHaveCount(1);
    await expect(joined.locator("[data-mission-stats-client]")).toBeVisible();
    await expect(joined.locator("[data-mission-line]")).toHaveCount(0);
    await expect(joined.locator("[data-mission-phase]")).toHaveCount(3);
    await expect(joined.locator('[data-mission-phase="vault-alarm"] dt')).toHaveText(
      "Vault 2 (alarm)",
    );
    await expect(joined.locator('[data-mission-phase="extraction"] dd')).toHaveText("49.8 s");
    await joined.scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath("mission-phases.png") });

    await page.locator('[data-mission-toggle="week-4"]').click();
    const rounds = page.locator('[data-mission-detail="week-4"]');
    await expect(rounds.locator("[data-mission-line]")).toHaveCount(1);
    await expect(rounds.locator('[data-mission-stat="slowest-wave"]')).toContainText(
      "Slowest round (#1)",
    );
    await expect(rounds.locator('[data-mission-stat="rounds"] dd')).toHaveText("3");
    await expect(rounds.locator('[data-mission-stat="conduits"] dd')).toHaveText("11");
    const relics = rounds.locator("[data-mission-relic]");
    await expect(relics).toHaveCount(2);
    await expect(relics.first()).toContainText("opened after 1:29");
    await expect(relics.last()).not.toContainText("opened after");
    await expect(relics.last()).toContainText("Not in the log");
    await rounds.scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath("mission-steps.png") });
  });

  test("times the rotations of the modes that set their own pace", async () => {
    await openMissions();
    await page.locator('[data-mission-toggle="week-7"]').click();
    const rotations = page.locator('[data-mission-detail="week-7"]');
    await expect(rotations.locator("[data-mission-line]")).toContainText("Time per rotation");
    await expect(rotations.locator('[data-mission-stat="slowest-wave"]')).toContainText(
      "Slowest rotation (#1)",
    );
  });

  test("shows each mission of a grouped result on its own", async () => {
    await openMissions();
    await page.locator('[data-mission-toggle="week-0"]').click();
    const runs = page.locator('[data-mission-detail="week-0"] [data-mission-run]');
    await expect(runs).toHaveCount(2);
    await expect(runs.first()).toContainText("Defense");
    await expect(runs.first().locator('[data-mission-stat="kills"] dd')).toHaveText("≈ 115");
    await expect(runs.last()).toContainText("Spy");
    await expect(runs.last().locator("[data-mission-phase]")).toHaveCount(3);
  });

  test("shows no slowest wave when there is only one", async () => {
    await openMissions();
    await page.locator('[data-mission-toggle="week-3"]').click();
    const single = page.locator('[data-mission-detail="week-3"]');
    await expect(single.locator('[data-mission-stat="average-wave"]')).toHaveCount(1);
    await expect(single.locator('[data-mission-stat="slowest-wave"]')).toHaveCount(0);
  });

  test("compares Onslaught zones by their kills, since the game sets their time", async () => {
    await openMissions();
    await page.locator('[data-mission-toggle="old-1"]').click();
    const zones = page.locator('[data-mission-detail="old-1"]');
    await expect(zones.locator('[data-mission-stat="average-zone"] dd')).toHaveText("≈ 523");
    await expect(zones.locator('[data-mission-stat="fewest-zone"]')).toContainText("zone 2");
    await expect(zones.locator('[data-mission-stat="average-wave"]')).toHaveCount(0);
    await expect(zones.locator("[data-mission-line]").nth(1)).toContainText("Kills per zone");

    const pace = zones.locator("[data-mission-line]").first();
    await expect(pace.locator("[data-chart-band]")).toHaveCount(3);
    await expect(pace.locator("svg")).toContainText("Zone 3");
    await pace
      .locator("[data-chart-band]")
      .nth(2)
      .hover({ position: { x: 4, y: 4 } });
    await expect(page.locator("[data-chart-tooltip]")).toHaveText(
      "Zone 3 in 2:32, 760 kills, 301 KPM",
    );
  });

  test("says whose kills a Railjack mission counts", async () => {
    await openMissions();
    for (const [id, notes] of [
      ["old-1", 0],
      ["old-2", 1],
    ] as const) {
      await page.locator(`[data-mission-toggle="${id}"]`).click();
      const detail = page.locator(`[data-mission-detail="${id}"]`);
      await expect(detail.locator('[data-mission-stat="kills"]')).toHaveCount(1);
      await expect(detail.locator("[data-mission-stats-crew]")).toHaveCount(notes);
    }
  });

  test("draws waves whose numbers start over, as in the Circuit", async () => {
    await openMissions();
    await page.locator('[data-mission-toggle="week-5"]').click();
    const detail = page.locator('[data-mission-detail="week-5"]');
    await expect(detail.locator('[data-mission-stat="kills"] dd')).toHaveText("≈ 115");
    await expect(detail.locator("[data-shared-by]")).toHaveAttribute("title", "Shared by bossip");
    await expect(detail.locator("[data-mission-stats-client]")).toHaveCount(0);
    await detail
      .locator("[data-mission-stats]")
      .screenshot({ path: test.info().outputPath("mission-shared.png") });
    const waves = detail.locator("[data-mission-line]").nth(1);
    await expect(waves.locator("[data-chart-point]")).toHaveCount(6);
  });

  test("pages through every recorded mission", async () => {
    await openMissions();
    await page.locator("[data-missions-more] button").click();
    await expect(page.locator("[data-mission-entry]")).toHaveCount(60);
    await expect(page.locator("[data-missions-more]")).toHaveCount(0);
  });

  test("periods, mission type and item search narrow the list and the totals", async () => {
    await openMissions();

    await page.locator('[data-missions-periods] [data-tour-tab="today"]').click();
    await expect(page.locator("[data-mission-entry]")).toHaveCount(2);
    await expect(missionsTile()).toHaveText("2");

    await page.locator('[data-missions-periods] [data-tour-tab="7d"]').click();
    await expect(page.locator("[data-mission-entry]")).toHaveCount(10);
    await expect(missionsTile()).toHaveText("11");

    await page.locator("[data-missions-type-filter]").selectOption("MT_DEFENSE");
    await expect(page.locator("[data-mission-entry]")).toHaveCount(5);

    await page.locator("[data-missions-type-filter]").selectOption("");
    await page.locator('[data-missions-periods] [data-tour-tab="all"]').click();
    await page.locator("[data-missions-search] input").fill("orokin");
    await expect(page.locator("[data-mission-entry]")).toHaveCount(2);
    await expect(page.locator('[data-mission-entry="today-2"]')).toHaveCount(1);
    await expect(page.locator('[data-mission-entry="old-0"]')).toHaveCount(1);

    await page.locator("[data-missions-search] input").fill("no item is called this");
    await expect(page.locator("[data-missions-no-match]")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("missions-no-match.png") });
  });

  test("a mission expands to its rewards and a reward opens its item popup", async () => {
    await openMissions();
    await page.locator('[data-mission-toggle="newest"]').click();
    const detail = page.locator('[data-mission-detail="newest"]');
    await expect(detail.locator("[data-reward-row]")).toHaveCount(2);
    await page.locator("[data-missions-items-toggle]").click();
    await page.screenshot({ path: test.info().outputPath("missions-expanded.png") });
    for (const id of ["week-1", "week-2"]) {
      const entry = page.locator(`[data-mission-entry="${id}"]`);
      await expect(entry).toBeVisible();
      await expect(entry.locator("[data-mission-toggle]")).toHaveCount(0);
      await expect(entry).not.toContainText(/nothing new/i);
    }
    await detail.locator(`[data-reward-row="${FORMA_BP}"] button`).click();
    await expect(page.locator('[role="dialog"] [data-item-detail]')).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test.describe("Last mission widget", () => {
    test("a fresh dashboard shows the newest mission with totals", async () => {
      await page.evaluate((key) => localStorage.removeItem(key), LAYOUT_KEY);
      await openDashboard();

      const widget = page.locator(WIDGET);
      await expect(widget).toHaveCount(1);
      await expect(widget.locator("[data-reward-row]")).toHaveCount(2);
      await expect(widget.locator('[data-reward-total="credits"] dd')).toHaveText("12,345");
      await expect(widget.locator('[data-reward-total="endo"] dd')).toHaveText("400");
      await expect(widget.locator("[data-last-mission-type]")).toHaveText(/survival/i);
      await expect(widget.locator("[data-last-mission-node]")).not.toHaveText("");
      await widget.screenshot({ path: test.info().outputPath("last-mission-newest.png") });
    });

    test("the picker switches between stored missions", async () => {
      await openDashboard();
      const widget = page.locator(WIDGET);
      const picker = widget.locator("[data-last-mission-picker] select");
      await expect(picker.locator("option")).toHaveCount(MISSION_REWARDS_RECENT_LIMIT);

      await picker.selectOption("today-2");
      await expect(widget.locator(`[data-reward-row="${OROKIN_CELL}"]`)).toHaveCount(1);

      await picker.selectOption("week-0");
      await expect(widget.locator("[data-last-mission-count]")).toBeVisible();

      await picker.selectOption("week-1");
      await expect(widget.locator("[data-last-mission-nothing]")).toBeVisible();
      await widget.screenshot({ path: test.info().outputPath("last-mission-nothing.png") });
    });

    test("the view-all link opens the Missions tab", async () => {
      await openDashboard();
      await page.locator(`${WIDGET} [data-last-mission-view-all]`).click();
      await expect(page.locator("[data-missions-view]")).toBeVisible({ timeout: 30_000 });
      await expect(page.locator("[data-missions-latest]")).toHaveAttribute(
        "data-missions-latest",
        "newest",
      );
    });

    test("a dashboard layout saved before the widget existed stays as it was", async () => {
      await page.evaluate(
        ([key, sections]) => {
          const layout = { version: 1, sections };
          localStorage.setItem(
            key as string,
            JSON.stringify({ version: 1, views: { dashboard: { narrow: layout, wide: layout } } }),
          );
        },
        [LAYOUT_KEY, SAVED_SECTIONS] as const,
      );
      await openDashboard();
      await expect(page.locator(WIDGET)).toHaveCount(0);
    });
  });

  // It switches tracking off for the rest of this harness.
  test("with tracking off the tab says so, keeps the history and links to the setting", async () => {
    await openMissions();
    await expect(page.locator('[data-missions-status="tracking-off"]')).toHaveCount(0);

    await openView(page, "settings");
    await page.locator('#content [data-tour-tab="general"]').click();
    const toggle = page.locator('[data-setting="missionTracking"] input[type="checkbox"]');
    await expect(toggle).toBeChecked();
    await toggle.uncheck();

    await openView(page, "missions");
    await expect(page.locator('[data-missions-status="tracking-off"]')).toBeVisible();
    await expect(page.locator("[data-missions-latest]")).toHaveAttribute(
      "data-missions-latest",
      "newest",
    );
    await page.screenshot({ path: test.info().outputPath("missions-tracking-off.png") });

    await page.locator("[data-missions-view] [data-mission-tracking-settings]").click();
    await expect(page.locator('[data-settings-panel="general"]')).toBeVisible();
    await expect(page.locator('[data-settings-section="missions"]')).toBeInViewport();
    await expect(toggle).not.toBeChecked();
  });

  // Last: it replaces the mission page handler for the rest of this harness.
  for (const earlier of ["replacement", "refresh"] as const) {
    test(`a refresh during a filter change keeps only the new filter's rows, ${earlier} answered first`, async () => {
      await openMissions();
      await page.locator("[data-missions-more] button").click();
      await expect(page.locator("[data-mission-entry]")).toHaveCount(60);

      await holdMissionPages(harness.app, true);
      // 58 missions brought Plastids, more than a page; week-1 and week-2 brought nothing.
      await page.locator("[data-missions-search] input").fill("plastid");
      await expect.poll(() => heldMissionPages(harness.app)).toBe(1);
      await announceMissionRewards(harness.app);
      await expect.poll(() => heldMissionPages(harness.app)).toBe(2);
      for (const index of earlier === "replacement" ? [0, 1] : [1, 0]) {
        await releaseMissionPage(harness.app, index);
      }

      await expect(page.locator("[data-mission-entry]")).toHaveCount(50);
      await expect(missionsTile()).toHaveText("59");
      await expect(page.locator('[data-mission-entry="week-1"]')).toHaveCount(0);
      await expect(page.locator('[data-mission-entry="week-2"]')).toHaveCount(0);
      await expect(page.locator("[data-missions-more]")).toBeVisible();

      await holdMissionPages(harness.app, false);
      await page.locator("[data-missions-more] button").click();
      await expect(page.locator("[data-mission-entry]")).toHaveCount(58);
      await expect(page.locator('[data-mission-entry="old-49"]')).toHaveCount(1);
      await expect(page.locator("[data-missions-more]")).toHaveCount(0);
    });
  }
});
