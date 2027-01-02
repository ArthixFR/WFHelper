import fs from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";
import createTestnet from "hyperdht/testnet";

import {
  closeElectronTestHarness,
  evaluateInMain,
  launchElectronTestHarness,
  overlayWindow,
  type ElectronTestHarness,
} from "./electronTestHarness";

// Two real apps, one hosting and one in its squad, linked over a network of their own.

const line = (t: number, text: string) => `${t.toFixed(3)} ${text}\r\n`;
const login = (name: string) => line(1, `Sys [Info]: Logged in ${name}`);
const member = (name: string, count: number) =>
  line(2, `Net [Info]: AddSquadMember: ${name}, mm=5f1c, squadCount=${count}`);
const started = (t: number, type: string) =>
  line(t, `Game [Info]: OnStateStarted, mission type=${type}`);
const kills = (t: number, count: number) =>
  line(
    t,
    `AI [Info]: OnAgentCreated /Npc/EliteSpacemanAgent1 Live 11 Spawned ${count + 10} Ticking 10 ` +
      "Paused 0 IgnoredTicking 0 MonitoredTicking 10 AllyLive 0 AllyActive 0 NeutralActive 0",
  );
/** A teammate's hit on an enemy already dead, which the host's log has too. */
const squadHit = (t: number, player: string) =>
  line(t, `Game [Info]: ${player} - new avatar: TennoAvatar12575`) +
  line(t, "Game [Info]: Damaging dead avatar: InfestedRunner1999Avatar1694") +
  line(t, "Game [Info]: dd.healthDamage=2147483520, instant kill: 0, base amount: 5e+09 (5e+09)") +
  line(t, "Game [Info]: Source: TennoAvatar12575") +
  line(t, "Game [Info]: Source obj type: /Lotus/Powersuits/Mesa/MesaPrime") +
  line(t, "Game [Info]: DT_FIRE - dmg pct: 1");
/** A hit past the cap on a living enemy, as the player's own log has it. */
const overflow = (t: number) =>
  line(t, "Sys [Error]: GOT NEGATIVE AMOUNT DAMAGE IN PROCESS TEXT: -2147445632") +
  line(t, "Sys [Error]: From source SentinelAvatar1618 and object TazronWeapon") +
  line(t, "Sys [Info]: To affected entity InfestedRunner1999Avatar1694");
const LAVOS_ROOT = "/Lotus/Powersuits/Alchemist/LavosPrime";
const CEDO_ROOT = "/Lotus/Weapons/Tenno/LongGuns/PrimeCedo/PrimeCedoWeapon";
const mission = (t: number, load: string) =>
  line(t, `Script [Info]: ThemedSquadOverlay.lua: Mission name: Zabala (Eris)`) +
  line(t, load) +
  started(t + 1, "MT_SURVIVAL");

interface PlayerApp {
  harness: ElectronTestHarness;
  log: string;
}

async function openSharing({ harness }: PlayerApp) {
  const { page } = harness;
  await page.locator('#sidebar [data-view="settings"]').click();
  await page.locator('[data-tour-tab="general"]').click();
  const section = page.locator('[data-settings-section="squad-share"]');
  await section.scrollIntoViewIfNeeded();
  return section;
}

test("a friend's app shows the host's kills and both players' capped hits", async () => {
  const testnet = await createTestnet(3);
  const apps: PlayerApp[] = [];
  const launch = async (name: string): Promise<PlayerApp> => {
    const log = test.info().outputPath(`EE-${name}.log`);
    fs.writeFileSync(log, line(0.1, "Sys [Diag]: Build Label: test") + login(name));
    const harness = await launchElectronTestHarness(`wfh-share-${name}-`, {
      env: {
        WFHELPER_EE_LOG: log,
        WFHELPER_SQUAD_BOOTSTRAP: `127.0.0.1:${testnet.bootstrap[0].port}`,
      },
      userDataFiles: {
        "overlay-settings.json": {
          killPaceOverlayEnabled: true,
          damageCapOverlayEnabled: true,
          damageCapOnlyMine: false,
          arbiLiveOverlayEnabled: true,
          // The name of whoever dealt a hit, recoloured and moved in the overlay editor.
          overlayLayouts: {
            damageCap: {
              version: 1,
              fields: { hitPlayer: { x: 4, y: 0, scale: 1, color: "#a1a1a1", hidden: false } },
            },
          },
        },
      },
    });
    const app = { harness, log };
    apps.push(app);
    return app;
  };

  try {
    const [host, guest] = await Promise.all([launch("HostTenno"), launch("GuestTenno")]);
    const [hostSection, guestSection] = [await openSharing(host), await openSharing(guest)];

    // Off until asked for: no code, no friends.
    await expect(hostSection.locator("[data-squad-share-code]")).toHaveCount(0);
    for (const section of [hostSection, guestSection]) {
      await section.locator('[data-setting="squad-share-enabled"] input').check();
      await expect(section.locator("[data-squad-share-code]")).toHaveValue(/^WFH1-[0-9a-f]+$/);
    }
    const codeOf = (section: typeof hostSection) =>
      section.locator("[data-squad-share-code]").inputValue();
    const add = async (section: typeof hostSection, code: string) => {
      await section.locator("[data-squad-share-draft]").fill(code);
      await section.locator("[data-squad-share-add]").click();
    };
    await add(hostSection, await codeOf(hostSection));
    await expect(hostSection.locator("[data-squad-share-message]")).toHaveText(
      "This is your own code.",
    );
    await add(hostSection, await codeOf(guestSection));
    await add(guestSection, await codeOf(hostSection));
    const friend = guestSection.locator('[data-setting="squad-share-friend"]');
    await expect(friend).toContainText("HostTenno");
    await expect(friend).toContainText("Not in your squad");

    // The same squad, as each of the two logs tells it.
    fs.appendFileSync(host.log, member("HostTenno", 1) + member("GuestTenno", 2));
    fs.appendFileSync(
      guest.log,
      line(2, "Net [Info]: JoinSquadSessionCallback. Session id=6a5f, host name=HostTenno") +
        member("GuestTenno", 1) +
        member("HostTenno", 2),
    );
    await expect(friend).toContainText("Connected", { timeout: 30_000 });
    await guest.harness.page.screenshot({ path: test.info().outputPath("share-settings.png") });

    fs.appendFileSync(
      host.log,
      mission(
        90,
        'Script [Info]: ThemedSquadOverlay.lua: Host loading {"name":"SolNode22"} with MissionInfo:',
      ) +
        kills(100, 0) +
        kills(160, 60) +
        kills(220, 1500),
    );
    fs.appendFileSync(
      guest.log,
      mission(90, 'Sys [Info]: Client loaded {"name":"SolNode22"} with MissionInfo:') +
        line(221, "Sys [Info]: x"),
    );
    const pace = await overlayWindow(guest.harness, "kill-pace-overlay.html");
    await expect(pace.locator("#kills")).toHaveText("1,500 kills");
    await expect(pace.locator("#kpm")).toHaveText("1,440");
    await expect(pace.locator("#shared .shared-mark")).toBeVisible();
    expect(
      await pace.evaluate(() => {
        const row = document.querySelector<HTMLElement>("#pace")!;
        const panel = document.querySelector("#panel")!.getBoundingClientRect();
        return row.scrollWidth <= row.clientWidth && panel.right <= innerWidth;
      }),
    ).toBe(true);
    await pace.screenshot({ path: test.info().outputPath("share-kpm.png") });
    // The host's own card has no mark.
    const own = await overlayWindow(host.harness, "kill-pace-overlay.html");
    await expect(own.locator("#kills")).toHaveText("1,500 kills");
    await expect(own.locator("#shared")).toBeHidden();

    // Each player's hits reach the other one, under the name of whoever dealt them.
    // The guest's app tells of one on a living enemy. The host's log alone has one on a dead
    // enemy, with its real amount: it counts here and goes back to the guest.
    fs.appendFileSync(guest.log, overflow(230));
    const hostCap = await overlayWindow(host.harness, "damage-cap-overlay.html");
    await expect(hostCap.locator(".hit-player")).toHaveText(["GuestTenno"]);
    await expect(hostCap.locator("#count")).toHaveText("Capped hits: 1");
    const guestCap = await overlayWindow(guest.harness, "damage-cap-overlay.html");
    await expect(guestCap.locator("#count")).toHaveText("Capped hits: 1");
    fs.appendFileSync(host.log, squadHit(230.5, "GuestTenno"));
    for (const cap of [hostCap, guestCap]) {
      await expect(cap.locator("#count")).toHaveText("Capped hits: 2");
      await expect(cap.locator(".hit-damage").first()).toHaveText("5B");
    }
    fs.appendFileSync(
      host.log,
      line(
        1.5,
        "Sys [Info]: LotusSentinelAvatar SentinelAvatar1618 setting owner player to HostTenno",
      ) + overflow(231),
    );
    await expect(guestCap.locator(".hit-player")).toHaveText(["HostTenno"]);
    await expect(guestCap.locator("#count")).toHaveText("Capped hits: 3");
    // The mark goes with the name, as the player has it.
    const mark = guestCap.locator(".hit-player .shared-mark");
    await expect(mark).toHaveCount(1);
    await expect(mark).toHaveCSS("background-color", "rgb(161, 161, 161)");
    const gap = await mark.evaluate((element) => {
      const name = element.parentElement!.querySelector(".hit-player-name")!;
      return element.getBoundingClientRect().left - name.getBoundingClientRect().right;
    });
    expect(gap).toBeGreaterThan(3);
    expect(gap).toBeLessThan(7);
    await expect(hostCap.locator("#count")).toHaveText("Capped hits: 3");

    // A third player has no app: what the host's log has of them goes on to the guest too.
    fs.appendFileSync(host.log, member("Stranger", 3) + squadHit(232, "Stranger"));
    fs.appendFileSync(guest.log, member("Stranger", 3));
    for (const cap of [hostCap, guestCap]) {
      await expect(cap.locator("#count")).toHaveText("Capped hits: 4");
      await expect(cap.locator(".hit-player-name").first()).toHaveText("Stranger");
    }
    await expect(hostCap.locator("#hits li").first().locator(".shared-mark")).toHaveCount(0);
    await expect(guestCap.locator("#hits li").first().locator(".shared-mark")).toHaveCount(1);
    await guestCap.screenshot({ path: test.info().outputPath("share-damage-cap.png") });

    // The mission ends for both. The guest's history has it without kills, as for any client.
    await evaluateInMain(guest.harness.app, ({ app }) => {
      const history = process.mainModule!.require(
        `${app.getAppPath()}/.electron-build/services/missionRewardsHistory`,
      ) as typeof import("../services/missionRewardsHistory");
      const run = { missionType: "MT_SURVIVAL", node: null, endedAt: Date.now() };
      const own = { kills: null, curve: null, waves: [], steps: [], objectives: [], relics: [] };
      history.appendSummary({
        id: "joined",
        endedAt: run.endedAt,
        readAt: run.endedAt,
        missionCount: 1,
        missionType: run.missionType,
        items: [],
        credits: 0,
        endo: 0,
      });
      history.attachStats({ ...run, stats: { ...own, durationSec: 149 } });
    });

    // An arbitration next: the guest's log names it, the host's app has the figures.
    const arbitration = (t: number, load: string) =>
      line(t, "Sys [Info]: EOM missionLocationUnlocked=1") +
      line(t + 50, load) +
      line(
        t + 53,
        "Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location SolNode409",
      ) +
      started(t + 60, "MT_SURVIVAL");
    fs.appendFileSync(
      host.log,
      arbitration(
        240,
        "Script [Info]: ThemedSquadOverlay.lua: Mission name: Mot (Void) - Arbitration",
      ) +
        kills(300, 0) +
        kills(360, 60) +
        kills(420, 300).replace("EliteSpacemanAgent1", "CorpusEliteShieldDroneAgent9"),
    );
    fs.appendFileSync(
      guest.log,
      arbitration(
        240,
        'Sys [Info]: Client loaded {"name":"SolNode409_EliteAlert"} with MissionInfo:',
      ),
    );
    await expect
      .poll(async () => {
        const [latest] = await guest.harness.page.evaluate(
          async () => (await window.api.getMissionRewards()).summaries,
        );
        return [latest?.stats?.kills, latest?.stats?.sharedBy];
      })
      .toEqual([1500, "HostTenno"]);
    const card = await overlayWindow(guest.harness, "arbi-overlay.html");
    await expect(card.locator("#kpi-kpm")).toHaveText("240");
    await expect(card.locator("#shared .shared-mark")).toBeVisible();
    const hostCard = await overlayWindow(host.harness, "arbi-overlay.html");
    for (const cardOf of [hostCard, card]) {
      await expect(cardOf.locator("#kpi-drones")).toHaveText("1");
      await expect(cardOf.locator("#kpi-kpm")).toHaveText("240");
    }
    await expect(hostCard.locator("#shared")).toBeHidden();
    await card.screenshot({ path: test.info().outputPath("share-arbitration.png") });

    // In the app the same mark says whose figures these are.
    const { page } = guest.harness;
    await page.locator('#sidebar [data-view="arbi"]').click();
    await page.locator('[data-tour-tab="live"]').click();
    const liveMark = page.locator("[data-arbi-live] [data-shared-by]");
    await expect(liveMark).toHaveAttribute("title", "Shared by HostTenno");
    await page
      .locator("[data-arbi-live]")
      .screenshot({ path: test.info().outputPath("share-live-tab.png") });

    // The host's app closes: its figures leave the guest's screen rather than stay frozen.
    await closeElectronTestHarness(host.harness);
    apps.splice(apps.indexOf(host), 1);
    await expect
      .poll(
        () =>
          evaluateInMain(guest.harness.app, ({ app }) => {
            const ipc = process.mainModule!.require(
              `${app.getAppPath()}/.electron-build/ipc/arbiOverlayIpc`,
            ) as typeof import("../ipc/arbiOverlayIpc");
            return ipc.isArbiLiveShown();
          }),
        { timeout: 45_000 },
      )
      .toBe(false);
    await openSharing(guest);
    await expect(friend).toContainText("In your squad");
  } finally {
    for (const { harness } of apps) await closeElectronTestHarness(harness);
    await testnet.destroy();
  }
});

test("a guest gets the host's payouts, then the arbitration and Profit-Taker runs", async () => {
  const testnet = await createTestnet(3);
  const apps: PlayerApp[] = [];
  const launch = async (name: string): Promise<PlayerApp> => {
    const log = test.info().outputPath(`EE-${name}.log`);
    fs.writeFileSync(log, line(0.1, "Sys [Diag]: Build Label: test") + login(name));
    const harness = await launchElectronTestHarness(`wfh-share-arbi-${name}-`, {
      env: {
        WFHELPER_EE_LOG: log,
        WFHELPER_SQUAD_BOOTSTRAP: `127.0.0.1:${testnet.bootstrap[0].port}`,
      },
    });
    const app = { harness, log };
    apps.push(app);
    return app;
  };
  try {
    const [host, guest] = await Promise.all([launch("HostTenno"), launch("GuestTenno")]);
    const codes: string[] = [];
    for (const { harness } of [host, guest]) {
      await harness.page.evaluate(() => window.api.setSquadShareEnabled(true));
      const code = () => harness.page.evaluate(async () => (await window.api.getSquadShare()).code);
      await expect.poll(code).toMatch(/^WFH1-/);
      codes.push((await code())!);
    }
    await host.harness.page.evaluate((code) => window.api.addSquadFriend(code), codes[1]);
    await guest.harness.page.evaluate((code) => window.api.addSquadFriend(code), codes[0]);
    fs.appendFileSync(host.log, member("HostTenno", 1) + member("GuestTenno", 2));
    fs.appendFileSync(
      guest.log,
      line(2, "Net [Info]: JoinSquadSessionCallback. Session id=6a5f, host name=HostTenno") +
        member("GuestTenno", 1) +
        member("HostTenno", 2),
    );
    await expect
      .poll(
        () =>
          guest.harness.page.evaluate(
            async () => (await window.api.getSquadShare()).friends[0]?.status,
          ),
        { timeout: 30_000 },
      )
      .toBe("connected");

    // A disruption round: only the host's log has the conduits, and so the rotation it paid.
    const load =
      line(10, "Script [Info]: ThemedSquadOverlay.lua: Mission name: Ur (Uranus)") +
      line(
        12,
        "Sys [Info]: SyncAutoPopulatedConsumables for mission MT_ARTIFACT with location ClanNode16",
      );
    const disruption = (t: number, text: string) =>
      line(t, `Script [Info]: SentientArtifactMission.lua: Disruption: ${text}`);
    for (const { log } of [host, guest]) fs.appendFileSync(log, load);
    const rewards = await overlayWindow(guest.harness, "loot-rotation-overlay.html");
    await expect(rewards.locator("#node")).toHaveText("Ur (Uranus)");
    fs.appendFileSync(
      host.log,
      disruption(20, "State change: ARTIFACT_ROUND") +
        disruption(80, "State change: ARTIFACT_ROUND_DONE") +
        disruption(80, "Total artifacts complete this round: 4"),
    );
    fs.appendFileSync(guest.log, disruption(80, "Endless mission reward given (client)"));
    await expect(rewards.locator("#rotation-done")).toHaveText(
      "Rotation B complete · 4/4 conduits defended",
    );
    await expect(rewards.locator("#shared .shared-mark")).toBeVisible();
    await rewards.screenshot({ path: test.info().outputPath("share-payout.png") });
    const over = line(100, "Sys [Info]: EOM missionLocationUnlocked=1");
    fs.appendFileSync(host.log, over);
    fs.appendFileSync(guest.log, over);

    // A real defense from its host's log; the guest's has neither its enemies nor its waves.
    const fixture = path.resolve(__dirname, "../tests/fixtures/arbi/stoefler-defense-ee.log");
    const lines = fs.readFileSync(fixture, "utf8").split(/\r?\n/).slice(3);
    const play = (part: string[]): void => {
      const seen = part.filter((text) => !/AI \[Info\]|WaveDefend\.lua/.test(text));
      fs.appendFileSync(host.log, part.join("\r\n") + "\r\n");
      fs.appendFileSync(guest.log, seen.join("\r\n") + "\r\n");
    };
    const paid = lines.findIndex((text) => /Created \S*DefenseReward\.swf/.test(text)) + 1;
    // The mission first: in the game its first payout is minutes away.
    const loaded = lines.findIndex((text) => text.includes("OnStateStarted")) + 1;
    play(lines.slice(0, loaded));
    await expect(rewards.locator("#node")).toHaveText("Stöfler (Lua)");
    play(lines.slice(loaded, paid));
    await expect(rewards.locator("#next-milestone")).toContainText("6");
    await expect(rewards.locator("#shared .shared-mark")).toBeVisible();
    play(lines.slice(paid));
    const { page } = guest.harness;
    const latest = () =>
      page.evaluate(async () => {
        const [run] = (await window.api.getArbiRuns()).runs;
        return run && [run.node, run.sharedBy, run.drones, run.stats?.waves?.length, run.logFile];
      });
    await expect
      .poll(latest, { timeout: 30_000 })
      .toEqual(["Stöfler (Lua)", "HostTenno", 3, 6, null]);

    const card = await overlayWindow(guest.harness, "arbi-overlay.html");
    await expect(card.locator("#panel-label")).toHaveText("Arbitration Complete");
    await expect(card.locator("#kpi-drones")).toHaveText("3");
    await expect(card.locator("#shared .shared-mark")).toBeVisible();

    await page.locator('#sidebar [data-view="arbi"]').click();
    const row = page.locator("tbody tr").first();
    await expect(row.locator("[data-shared-by]")).toHaveAttribute("title", "Shared by HostTenno");
    await page.screenshot({ path: test.info().outputPath("share-run-list.png") });
    await row.click();
    await expect(page.locator("[data-shared-by]").first()).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("share-run-detail.png"), fullPage: true });

    // A real Profit-Taker from its host's log; the guest's has nothing of the orb.
    const orb = fs
      .readFileSync(path.resolve(__dirname, "../tests/fixtures/pt/host-single-run.log"), "utf8")
      .split(/\r?\n/);
    fs.appendFileSync(
      guest.log,
      orb.filter((text) => !/Camper/.test(text) && !/EOM|TryTown/.test(text)).join("\r\n") + "\r\n",
    );
    fs.appendFileSync(host.log, orb.join("\r\n") + "\r\n");
    const orbRun = () =>
      page.evaluate(async () => {
        const [run] = (await window.api.getPtRuns()).runs;
        return run && [run.sharedBy, run.phases.length, run.complete, run.logFile];
      });
    await expect.poll(orbRun, { timeout: 30_000 }).toEqual(["HostTenno", 4, true, null]);
    await page.locator('[data-tour-tab="profitTaker"]').click();
    await expect(page.locator("tbody tr [data-shared-by]")).toHaveAttribute(
      "title",
      "Shared by HostTenno",
    );
    await page.screenshot({ path: test.info().outputPath("share-pt-list.png") });
  } finally {
    for (const { harness } of apps) await closeElectronTestHarness(harness);
    await testnet.destroy();
  }
});

test("friends see each other's relic plan, and what their own relics give each other", async () => {
  const testnet = await createTestnet(3);
  const apps: PlayerApp[] = [];
  const projections = "/Lotus/Types/Game/Projections/";
  const launch = async (name: string, root: string, relics: string[]): Promise<PlayerApp> => {
    const log = test.info().outputPath(`EE-${name}.log`);
    fs.writeFileSync(log, line(0.1, "Sys [Diag]: Build Label: test") + login(name));
    const harness = await launchElectronTestHarness(`wfh-share-plan-${name}-`, {
      env: {
        WFHELPER_EE_LOG: log,
        WFHELPER_SQUAD_BOOTSTRAP: `127.0.0.1:${testnet.bootstrap[0].port}`,
      },
      inventory: {
        Suits: [],
        LevelKeys: relics.map((relic) => ({ ItemType: projections + relic, ItemCount: 3 })),
      },
      storage: {
        wf_relics_page: "plan",
        wf_relic_plan: JSON.stringify({ goals: [{ root, count: 1 }], share: true }),
      },
    });
    const app = { harness, log };
    apps.push(app);
    return app;
  };
  try {
    const [host, guest] = await Promise.all([
      // Meso V17: Lavos Blueprint. Axi D6: Lavos Chassis and Cedo Barrel. Lith G14: Lavos Chassis.
      launch("HostTenno", LAVOS_ROOT, ["T2VoidProjectionCitrinePrimeBBronze"]),
      launch("GuestTenno", CEDO_ROOT, [
        "T4VoidProjectionVorunaPrimeBBronze",
        "T1VoidProjectionGyrePrimeDBronze",
      ]),
    ]);
    const codes: string[] = [];
    for (const { harness } of [host, guest]) {
      await harness.page.evaluate(() => window.api.setSquadShareEnabled(true));
      const code = () => harness.page.evaluate(async () => (await window.api.getSquadShare()).code);
      await expect.poll(code).toMatch(/^WFH1-/);
      codes.push((await code())!);
    }
    await host.harness.page.evaluate((code) => window.api.addSquadFriend(code), codes[1]);
    await guest.harness.page.evaluate((code) => window.api.addSquadFriend(code), codes[0]);
    fs.appendFileSync(host.log, member("HostTenno", 1) + member("GuestTenno", 2));
    fs.appendFileSync(
      guest.log,
      line(2, "Net [Info]: JoinSquadSessionCallback. Session id=6a5f, host name=HostTenno") +
        member("GuestTenno", 1) +
        member("HostTenno", 2) +
        line(3, "    activeMissionTag=VoidT6"),
    );

    const { page } = guest.harness;
    await page.locator('#sidebar [data-view="relics"]').click();
    const friend = page.locator('[data-relic-plan-friend="HostTenno"]');
    await expect(friend).toContainText("Lavos Chassis", { timeout: 30_000 });
    await expect(friend).not.toContainText("Cedo");
    // The Omnia fissure takes both: the relic for the guest first, the one for the host last.
    const current = page.locator("[data-relic-plan-current]");
    await expect(current).toHaveAttribute("data-relic-plan-current", "Axi D6");
    await expect(current).toContainText("Lavos Chassis · HostTenno");
    await expect(page.locator("[data-relic-plan-then]")).toHaveAttribute(
      "data-relic-plan-then",
      "Lith G14",
    );
    await page.screenshot({ path: test.info().outputPath("share-plan.png") });

    fs.appendFileSync(
      guest.log,
      line(4, "Script [Info]: ThemedProjectionManager.lua: LoadingCompleteEnd"),
    );
    const overlay = await overlayWindow(guest.harness, "mode=planner");
    await expect(overlay.locator(".open-fissure")).toHaveText("Omnia with HostTenno");
    await expect(overlay.locator(".open-first")).toContainText("Axi D6");
    await expect(overlay.locator(".open-first .open-friend")).toHaveText("Lavos Chassis");
    await expect(overlay.locator(".open-legend")).toHaveText("for youfor HostTenno");
    await expect(overlay.locator(".open-friend-next")).toHaveText(
      "HostTenno opens Meso V17: you have none",
    );
    await overlay.screenshot({ path: test.info().outputPath("share-plan-overlay.png") });

    // Taken back at once, on both the tab and the relic screen.
    await host.harness.page.locator('#sidebar [data-view="relics"]').click();
    await host.harness.page.locator("[data-relic-plan-share]").uncheck();
    await expect(friend).toHaveCount(0);
    await expect(overlay.locator(".open-fissure")).toHaveText("Omnia");
    await expect(page.locator("[data-relic-plan-then]")).toHaveCount(0);
  } finally {
    for (const { harness } of apps) await closeElectronTestHarness(harness);
    await testnet.destroy();
  }
});
