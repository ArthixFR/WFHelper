import fs from "node:fs";

import { expect, test } from "@playwright/test";

import {
  closeElectronTestHarness,
  evaluateInMain,
  launchElectronTestHarness,
  overlayWindow,
  type ElectronTestHarness,
} from "./electronTestHarness";

const line = (t: number, text: string) => `${t.toFixed(3)} ${text}\r\n`;
const started = (t: number, type: string) =>
  line(t, `Game [Info]: OnStateStarted, mission type=${type}`);
/** A spawn line that puts the host at this many kills, with ten enemies alive. */
const kills = (t: number, count: number) =>
  line(
    t,
    `AI [Info]: OnAgentCreated /Npc/EliteSpacemanAgent1 Live 11 Spawned ${count + 10} Ticking 10 ` +
      "Paused 0 IgnoredTicking 0 MonitoredTicking 10 AllyLive 0 AllyActive 0 NeutralActive 0",
  );

async function press(harness: ElectronTestHarness, key: "toggle" | "interact"): Promise<void> {
  await evaluateInMain(
    harness.app,
    ({ app }, key) => {
      const ipc = process.mainModule!.require(
        `${app.getAppPath()}/.electron-build/ipc/killPaceOverlayIpc`,
      ) as typeof import("../ipc/killPaceOverlayIpc");
      if (key === "toggle") ipc.toggleKillPace();
      else ipc.setKillPaceInteractive(true, { focus: false });
    },
    key,
  );
}

function shown(harness: ElectronTestHarness): Promise<boolean> {
  return evaluateInMain(harness.app, ({ app }) => {
    const ipc = process.mainModule!.require(
      `${app.getAppPath()}/.electron-build/ipc/killPaceOverlayIpc`,
    ) as typeof import("../ipc/killPaceOverlayIpc");
    return ipc.isKillPaceShown();
  });
}

test("the live KPM sits beside the minimap and follows its mission and hotkey", async () => {
  const eeLog = test.info().outputPath("EE.log");
  fs.writeFileSync(eeLog, "0.100 Sys [Diag]: Build Label: test\r\n");
  const harness = await launchElectronTestHarness("wfh-kill-pace-", {
    env: { WFHELPER_EE_LOG: eeLog },
    userDataFiles: { "overlay-settings.json": { killPaceOverlayEnabled: true } },
  });
  const errors: string[] = [];
  try {
    fs.appendFileSync(
      eeLog,
      started(100, "MT_SURVIVAL") + kills(100, 0) + kills(160, 60) + kills(220, 1500),
    );
    const overlay = await overlayWindow(harness, "kill-pace-overlay.html");
    overlay.on("pageerror", (error) => errors.push(error.message));
    await expect(overlay.locator("#kpm")).toHaveText("1,440");
    await expect(overlay.locator("#average")).toHaveText("Avg. 750");
    await expect(overlay.locator("#kills")).toHaveText("1,500 kills");
    await expect(overlay.locator("#host-only")).toBeHidden();
    await expect(overlay.locator("#btn-close")).toBeHidden();

    const place = await evaluateInMain(harness.app, ({ app, screen }) => {
      const ipc = process.mainModule!.require(
        `${app.getAppPath()}/.electron-build/ipc/killPaceOverlayIpc`,
      ) as typeof import("../ipc/killPaceOverlayIpc");
      const { bounds, workArea } = screen.getPrimaryDisplay();
      const rect = ipc.getKillPacePlacementRect();
      return {
        left: (rect.x - workArea.x) / Math.min(bounds.width, (bounds.height * 16) / 9),
        top: rect.y - workArea.y,
      };
    });
    expect(place.left).toBeCloseTo(0.175, 2);
    expect(place.top).toBeLessThan(20);

    /** On one line, whole, inside the window. */
    const fits = () =>
      overlay.evaluate(() => {
        const row = document.querySelector<HTMLElement>("#pace")!;
        const panel = document.querySelector("#panel")!.getBoundingClientRect();
        return (
          row.scrollWidth <= row.clientWidth && row.clientHeight < 32 && panel.right <= innerWidth
        );
      });
    expect(await fits()).toBe(true);
    await overlay.screenshot({ path: test.info().outputPath("kill-pace-passive.png") });
    await press(harness, "interact");
    await expect(overlay.locator("#btn-close")).toBeVisible();
    await expect(overlay.locator("#footer")).toBeVisible();
    expect(
      await overlay.evaluate(
        () => document.querySelector("#footer")!.getBoundingClientRect().bottom <= innerHeight,
      ),
    ).toBe(true);
    await overlay.screenshot({ path: test.info().outputPath("kill-pace-interactive.png") });

    // Closed from its button, it stays away until the hotkey brings it back.
    await overlay.locator("#btn-close").click();
    await expect.poll(() => shown(harness)).toBe(false);
    await press(harness, "toggle");
    await expect.poll(() => shown(harness)).toBe(true);

    fs.appendFileSync(eeLog, line(400, "Sys [Info]: EOM missionLocationUnlocked=1"));
    await expect.poll(() => shown(harness)).toBe(false);

    // A client's log has no spawns: only the hotkey shows the card, which says why it is empty.
    fs.appendFileSync(eeLog, started(500, "MT_SURVIVAL") + line(520, "Sys [Info]: x"));
    await overlay.waitForTimeout(3_000);
    expect(await shown(harness)).toBe(false);
    await press(harness, "toggle");
    await expect(overlay.locator("#kpm")).toHaveText("—");
    await expect(overlay.locator("#host-only")).toHaveText("Kills only show when you host");
    await expect(overlay.locator("#kills")).toBeHidden();
    expect(await fits()).toBe(true);
    await overlay.screenshot({ path: test.info().outputPath("kill-pace-client.png") });
    expect(errors).toEqual([]);
  } finally {
    await closeElectronTestHarness(harness);
  }
});

test("a setting shows the live KPM in the modes that leave it out", async () => {
  const eeLog = test.info().outputPath("EE.log");
  fs.writeFileSync(eeLog, "0.100 Sys [Diag]: Build Label: test\r\n");
  const harness = await launchElectronTestHarness("wfh-kill-pace-always-", {
    env: { WFHELPER_EE_LOG: eeLog },
  });
  try {
    const { page } = harness;
    await page.locator('#sidebar [data-view="settings"]').click();
    await page.locator('[data-tour-tab="overlay"]').click();
    const always = page.locator('[data-setting="kill-pace-always-shown"] input');
    await expect(always).toBeDisabled();
    await page.locator('[data-setting="killPaceOverlay"] input').check();
    await expect(always).toBeEnabled();
    await expect(always).not.toBeChecked();

    fs.appendFileSync(eeLog, started(100, "MT_INTEL") + kills(100, 0) + kills(160, 60));
    await page.waitForTimeout(3_000);
    expect(await shown(harness)).toBe(false);

    await always.check();
    const overlay = await overlayWindow(harness, "kill-pace-overlay.html");
    await expect(overlay.locator("#kills")).toHaveText("60 kills");
    await always.scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath("kill-pace-always-setting.png") });

    await always.uncheck();
    await expect.poll(() => shown(harness)).toBe(false);
  } finally {
    await closeElectronTestHarness(harness);
  }
});

test("an arbitration has its KPM on the live card instead", async () => {
  const eeLog = test.info().outputPath("EE.log");
  fs.writeFileSync(eeLog, "0.100 Sys [Diag]: Build Label: test\r\n");
  const harness = await launchElectronTestHarness("wfh-kill-pace-arbi-", {
    env: { WFHELPER_EE_LOG: eeLog },
    userDataFiles: {
      "overlay-settings.json": { killPaceOverlayEnabled: true, arbiLiveOverlayEnabled: true },
    },
  });
  try {
    fs.appendFileSync(
      eeLog,
      line(90, "Script [Info]: ThemedSquadOverlay.lua: Mission name: Mot (Void) - Arbitration") +
        line(
          93,
          "Sys [Info]: SyncAutoPopulatedConsumables for mission MT_SURVIVAL with location SolNode409",
        ) +
        started(100, "MT_SURVIVAL") +
        kills(100, 0) +
        kills(160, 60) +
        kills(220, 300),
    );
    const card = await overlayWindow(harness, "arbi-overlay.html");
    await expect(card.locator("#run-pace")).toBeVisible();
    await expect(card.locator("#kpi-kpm")).toHaveText("240");
    expect(
      await card.evaluate(() => {
        const grid = document.querySelector("#kpi-grid")!;
        return grid.scrollHeight <= grid.clientHeight + 1;
      }),
    ).toBe(true);
    await card.screenshot({ path: test.info().outputPath("arbi-live-kpm.png") });
    expect(await shown(harness)).toBe(false);
  } finally {
    await closeElectronTestHarness(harness);
  }
});
