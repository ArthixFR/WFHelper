// The squad's live kills per minute: a small card beside the game's minimap, on for the
// whole mission in the modes where killing is the point, or in all of them on request. Its
// hotkey shows or hides it for the mission at hand. Passive and click-through like the other
// overlays.

import path from "node:path";

import { BrowserWindow, app, screen } from "electron";

import ctx from "./context";
import { assertKillPaceSender, onAuthorized } from "./ipcSecurity";
import {
  createOverlayWindowBoundsChangeHandler,
  createOverlayWindowsController,
} from "./overlay/windows";
import { registerZOrderSubscriber, returnFocusToWarframe, syncUnfocusHide } from "./overlay/zOrder";
import {
  isArbiLiveOverlayEnabled,
  isKillPaceOverlayEnabled,
  overlaysStartInteractive,
} from "../config/runtime/overlaySettings";
import {
  KILL_PACE_CLOSE,
  KILL_PACE_DATA,
  KILL_PACE_INTERACTION,
  KILL_PACE_READY,
} from "../config/shared/ipcChannels";
import { getOverlayDescriptor } from "../config/shared/overlayLayout";
import { withScope } from "../services/logger";
import { squadArbiStats, squadMission, type SquadMission } from "../services/squadMission";
import { hardenBrowserWindowNavigation } from "../services/windowSecurity";

const log = withScope("killPaceOverlay");

const WINDOW_FILE = path.join(app.getAppPath(), "renderer", "kill-pace-overlay.html");
const { width: WIN_W, height: WIN_H } = getOverlayDescriptor("killPace").canvas;
/** As often as the live arbitration card; the log itself comes in every second or so. */
const REFRESH_MS = 2_000;
/** The minimap ends some 320 px into a 1920 px screen. */
const MINIMAP_RATIO = 0.175;

let interactive = false;
let refreshTimer: ReturnType<typeof setInterval> | null = null;
/** What the hotkey asked for, for that mission alone. */
let asked: { missionId: number; shown: boolean } | null = null;
let persistOverlaySettings: (() => void) | null = null;

const rememberOverlayWindowBounds = createOverlayWindowBoundsChangeHandler({
  ctx,
  save: () => {
    persistOverlaySettings?.();
  },
});

const controller = createOverlayWindowsController({
  app,
  BrowserWindow,
  screen,
  ctx,
  getOverlayWindow: () => ctx.killPaceWindow,
  setOverlayWindow: (window) => {
    ctx.killPaceWindow = window;
  },
  getOverlayInteractiveMode: () => interactive,
  setOverlayInteractiveModeState: (enabled) => {
    interactive = enabled;
  },
  log,
  hardenBrowserWindowNavigation,
  overlayWindowFile: WINDOW_FILE,
  windowLabel: "kill pace window",
  windowTitle: "WFHelper Live KPM",
  // Shares the arbitration summary's preload, which exposes this bridge too.
  preloadFileName: "preload-arbi.js",
  placement: "top-left",
  leftRatio: MINIMAP_RATIO,
  displayMode: "primary",
  windowWidth: WIN_W,
  windowHeight: WIN_H,
  minWindowWidth: 160,
  minWindowHeight: 40,
  transparent: true,
  hasShadow: false,
  windowStateKey: "killPace",
  onWindowBoundsChanged: rememberOverlayWindowBounds,
});

registerZOrderSubscriber({
  isActive: isKillPaceShown,
  sync: (warframeFocused, foreground) => {
    syncUnfocusHide("kill pace", [controller], warframeFocused, foreground);
  },
});

export function isKillPaceShown(): boolean {
  return controller.isOverlayWindowVisible() || controller.isHiddenByUnfocus();
}

export function isKillPaceInteractive(): boolean {
  return interactive;
}

export function isKillPaceWindow(win: BrowserWindow | null): boolean {
  return !!win && !!ctx.killPaceWindow && win === ctx.killPaceWindow;
}

function pushInteraction(): void {
  controller.sendOverlayEvent(KILL_PACE_INTERACTION, { interactive });
}

/** Called by the interaction hotkey; the caller hands focus back to the game. */
export function setKillPaceInteractive(next: boolean, options: { focus?: boolean } = {}): void {
  if (!isKillPaceShown()) return;
  controller.restoreAfterUnfocus();
  interactive = next;
  controller.setOverlayInteractiveMode(next, options);
  pushInteraction();
}

function hideKillPace(source: string): void {
  if (!isKillPaceShown()) return;
  const wasInteractive = interactive;
  interactive = false;
  controller.setOverlayInteractiveMode(false);
  // Before the hide: the game only takes focus back from one of our windows.
  if (wasInteractive) returnFocusToWarframe();
  pushInteraction();
  controller.hideOverlayWindow();
  log.info(`[KillPace] hidden via ${source}`);
}

/** The live arbitration card has the KPM already. */
function isOnArbiCard(): boolean {
  return isArbiLiveOverlayEnabled(ctx.overlaySettings) && squadArbiStats()?.hostTelemetry === true;
}

function isWanted(mission: SquadMission): boolean {
  if (asked?.missionId === mission.id) return asked.shown;
  const inMode = mission.fighting || ctx.overlaySettings.killPaceAlwaysShown === true;
  return inMode && mission.pace !== null && !isOnArbiCard();
}

function refresh(): void {
  const mission = squadMission();
  if (!mission || !isWanted(mission)) {
    hideKillPace(mission ? "mission mode" : "mission end");
    return;
  }
  if (!isKillPaceShown()) {
    interactive = overlaysStartInteractive(ctx.overlaySettings, process.platform);
    log.info(`[KillPace] showing for ${mission.missionType}`);
    controller.createOverlayWindow();
    pushInteraction();
  }
  controller.sendOverlayEvent(
    KILL_PACE_DATA,
    mission.pace && { ...mission.pace, shared: mission.via !== null },
  );
}

function askFor(shown: boolean, source: string): void {
  const mission = squadMission();
  if (!mission) return;
  asked = { missionId: mission.id, shown };
  log.info(`[KillPace] ${shown ? "shown" : "hidden"} for this mission via ${source}`);
  refresh();
}

/** The hotkey: flips the card for the mission going on; the next one follows its mode again. */
export function toggleKillPace(source = "hotkey"): void {
  if (!isKillPaceOverlayEnabled(ctx.overlaySettings)) return;
  askFor(!isKillPaceShown(), source);
}

/** Starts or stops the card with its setting. */
export function syncKillPaceOverlay(): void {
  if (!isKillPaceOverlayEnabled(ctx.overlaySettings)) {
    if (refreshTimer) clearInterval(refreshTimer);
    refreshTimer = null;
    asked = null;
    hideKillPace("settings");
  } else if (!refreshTimer) {
    refreshTimer = setInterval(refresh, REFRESH_MS);
    refreshTimer.unref?.();
  }
}

export function configureOverlaySettingsPersistence(persist: () => void): void {
  persistOverlaySettings = persist;
}

export function getKillPacePlacementRect() {
  return controller.getOverlayBoundsForActiveDisplay();
}

export function positionKillPaceWindow(): void {
  controller.positionOverlayWindow(controller.getAnchorMeta());
}

/** Theme and language pushes reach this window with the other overlays. */
export function sendToKillPaceWindow(channel: string, payload: unknown): void {
  controller.sendOverlayEvent(channel, payload);
}

export function register(): void {
  syncKillPaceOverlay();
  onAuthorized(KILL_PACE_READY, assertKillPaceSender, (event) => {
    controller.markRendererReady(event.sender.id);
  });
  onAuthorized(KILL_PACE_CLOSE, assertKillPaceSender, () => askFor(false, "close-button"));
}
