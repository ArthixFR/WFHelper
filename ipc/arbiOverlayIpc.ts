import { getOverlayDescriptor } from "../config/shared/overlayLayout";
import ctx from "./context";
import {
  assertArbiSummarySender,
  assertMainRendererSender,
  handleAuthorized,
  onAuthorized,
} from "./ipcSecurity";
import {
  createOverlayWindowBoundsChangeHandler,
  createOverlayWindowsController,
} from "./overlay/windows";
import { registerZOrderSubscriber, returnFocusToWarframe, syncUnfocusHide } from "./overlay/zOrder";
import { withScope } from "../services/logger";
import { hardenBrowserWindowNavigation } from "../services/windowSecurity";
import {
  isArbiLiveOverlayEnabled,
  isArbiSummaryOverlayEnabled,
  overlaysStartInteractive,
} from "../config/runtime/overlaySettings";
import {
  buildArbiLivePayload,
  buildArbiSummaryPayload,
  type ArbiLiveTabPayload,
  type ArbiSummaryPayload,
} from "../config/shared/arbiSummary";
import { getArbiTierMap } from "../services/arbiTiers";
import { squadArbiStats, squadMission } from "../services/squadMission";
import type { ArbiLiveStats, ArbiRunRecord } from "../config/shared/arbiTypes";
import {
  ARBI_LIVE_UPDATED,
  ARBI_LIVE_WATCH,
  ARBI_OPEN_RUN,
  ARBI_SUMMARY_CLOSE,
  ARBI_SUMMARY_DATA,
  ARBI_SUMMARY_OPEN_DETAILS,
  ARBI_SUMMARY_READY,
} from "../config/shared/ipcChannels";

import { BrowserWindow, app, screen } from "electron";
import path from "node:path";

const log = withScope("arbiOverlayIpc");

const APP_ROOT = app.getAppPath();
const ARBI_SUMMARY_WINDOW_FILE = path.join(APP_ROOT, "renderer", "arbi-overlay.html");

const AUTO_HIDE_MS = 60_000;
/** Live stats move with the log; every 2 s keeps them current at little cost. */
const LIVE_REFRESH_MS = 2_000;
/** How long the live card lingers after its run ends, waiting for the summary. */
const LIVE_END_GRACE_MS = 10_000;
const WIN_W = getOverlayDescriptor("arbiSummary").canvas.width;
const WIN_H = getOverlayDescriptor("arbiSummary").canvas.height;

/** The window shows the run still going. */
let liveShown = false;
/** The interaction hotkey unlocked the live card. */
let liveInteractive = false;
let persistOverlaySettings: (() => void) | null = null;
const rememberOverlayWindowBounds = createOverlayWindowBoundsChangeHandler({
  ctx,
  save: () => {
    persistOverlaySettings?.();
  },
});

export const arbiSummaryWindowsController = createOverlayWindowsController({
  app,
  BrowserWindow,
  screen,
  ctx,
  getOverlayWindow: () => ctx.arbiSummaryWindow,
  setOverlayWindow: (window) => {
    ctx.arbiSummaryWindow = window;
  },
  getOverlayInteractiveMode: () => liveInteractive,
  setOverlayInteractiveModeState: (enabled) => {
    liveInteractive = enabled;
  },
  persistBoundsWhenPassive: true,
  // The finished run's card is there to be clicked. The live card sits over the
  // game for the whole run, so it stays passive like the other in-game overlays
  // until the interaction hotkey unlocks it.
  neverClickThrough: () => !liveShown,
  log,
  hardenBrowserWindowNavigation,
  overlayWindowFile: ARBI_SUMMARY_WINDOW_FILE,
  windowLabel: "arbi summary window",
  windowTitle: "WFHelper Arbitration Summary",
  preloadFileName: "preload-arbi.js",
  placement: "top-right",
  displayMode: "primary",
  windowWidth: WIN_W,
  windowHeight: WIN_H,
  minWindowWidth: WIN_W,
  minWindowHeight: WIN_H,
  transparent: true,
  hasShadow: false,
  windowStateKey: "arbiSummary",
  onWindowBoundsChanged: rememberOverlayWindowBounds,
});

registerZOrderSubscriber({
  isActive: () =>
    arbiSummaryWindowsController.isOverlayWindowVisible() ||
    arbiSummaryWindowsController.isHiddenByUnfocus(),
  sync: (warframeFocused, foreground) => {
    syncUnfocusHide("arbi summary", [arbiSummaryWindowsController], warframeFocused, foreground);
  },
});

export function isArbiSummaryWindow(win: InstanceType<typeof BrowserWindow>): boolean {
  return !!ctx.arbiSummaryWindow && win === ctx.arbiSummaryWindow;
}

function hideArbiSummary(): void {
  arbiSummaryWindowsController.clearOverlayAutoHideTimer();
  arbiSummaryWindowsController.hideOverlayWindow();
}

/** Run the summary overlay last showed; its later updates repaint it in place. */
let shownRunId: string | null = null;

/** Repaints the summary when it still shows this run, without restarting its auto-hide. */
export function refreshArbiSummary(run: ArbiRunRecord): void {
  if (run.id !== shownRunId || !arbiSummaryWindowsController.isOverlayWindowVisible()) return;
  const payload = buildArbiSummaryPayload(run, getArbiTierMap());
  if (payload) arbiSummaryWindowsController.sendOverlayEvent(ARBI_SUMMARY_DATA, payload);
}

/** Last live card sent, repainted when the hotkey flips it. */
let lastLivePayload: ArbiSummaryPayload | null = null;
/** Closed during this run; it stays closed until the run ends. */
let liveDismissed = false;
let liveTimer: ReturnType<typeof setInterval> | null = null;

interface LiveWatcher {
  send(channel: string, payload: unknown): void;
  isDestroyed(): boolean;
}

/** Renderers with the live analysis tab open, by webContents id. */
const liveWatchers = new Map<number, LiveWatcher>();
/** The watchers were last told there is no run, so silence can wait for a new one. */
let watchersToldIdle = false;

function livePayloadFor(stats: ArbiLiveStats | null): ArbiLiveTabPayload | null {
  const overview = stats ? buildArbiLivePayload(stats, getArbiTierMap()) : null;
  return overview && stats
    ? { overview: { ...overview, via: squadMission()?.via ?? null }, stats: stats.stats ?? null }
    : null;
}

function tickArbiLive(): void {
  const watching = liveWatchers.size > 0;
  const stats = squadArbiStats(watching);
  if (isArbiLiveOverlayEnabled(ctx.overlaySettings)) showLiveOverlay(stats);
  if (!watching) return;
  const payload = livePayloadFor(stats);
  if (!payload && watchersToldIdle) return;
  watchersToldIdle = !payload;
  for (const [id, watcher] of liveWatchers) {
    if (watcher.isDestroyed()) liveWatchers.delete(id);
    else watcher.send(ARBI_LIVE_UPDATED, payload);
  }
  if (liveWatchers.size === 0) syncArbiLiveOverlay();
}

function showLiveOverlay(stats: ArbiLiveStats | null): void {
  const payload = stats ? buildArbiLivePayload(stats, getArbiTierMap()) : null;
  if (!payload) {
    liveDismissed = false;
    if (liveShown) {
      leaveLiveMode();
      // The summary usually follows within seconds and takes the window over;
      // a run too short to save just lets the live card fade.
      arbiSummaryWindowsController.scheduleOverlayAutoHide(LIVE_END_GRACE_MS);
    }
    return;
  }
  if (liveDismissed) return;
  if (!liveShown) {
    liveShown = true;
    liveInteractive = overlaysStartInteractive(ctx.overlaySettings, process.platform);
    shownRunId = null;
    log.info(`[ArbiSummary] showing live stats for ${payload.node}`);
    arbiSummaryWindowsController.clearOverlayAutoHideTimer();
    arbiSummaryWindowsController.createOverlayWindow();
  }
  const mission = squadMission();
  sendLivePayload({
    ...payload,
    recentKpm: mission?.pace?.recentKpm ?? null,
    via: mission?.via ?? null,
  });
}

function sendLivePayload(payload: ArbiSummaryPayload): void {
  lastLivePayload = payload;
  const hotkey =
    ctx.overlaySettings.interactionHotkeyEnabled !== false
      ? String(ctx.overlaySettings.interactionHotkey || "")
      : "";
  arbiSummaryWindowsController.sendOverlayEvent(ARBI_SUMMARY_DATA, {
    ...payload,
    interaction: { interactive: liveInteractive, hotkey },
  });
}

/** Back to the finished-run card's input state; the game gets its focus back. */
function leaveLiveMode(): void {
  const wasInteractive = liveInteractive;
  liveShown = false;
  liveInteractive = false;
  lastLivePayload = null;
  arbiSummaryWindowsController.setOverlayInteractiveMode(false);
  if (wasInteractive) returnFocusToWarframe();
}

/** The live card is on screen, or only hidden while the game is in the background. */
export function isArbiLiveShown(): boolean {
  return (
    liveShown &&
    (arbiSummaryWindowsController.isOverlayWindowVisible() ||
      arbiSummaryWindowsController.isHiddenByUnfocus())
  );
}

export function isArbiLiveInteractive(): boolean {
  return liveInteractive;
}

/** Called by the interaction hotkey; the caller hands focus back to the game. */
export function setArbiLiveInteractive(next: boolean, options: { focus?: boolean } = {}): void {
  if (!isArbiLiveShown()) return;
  arbiSummaryWindowsController.restoreAfterUnfocus();
  liveInteractive = next;
  arbiSummaryWindowsController.setOverlayInteractiveMode(next, options);
  if (lastLivePayload) sendLivePayload(lastLivePayload);
}

/** Starts or stops the live updates: they run while the overlay setting is on
 * or an analysis tab watches. */
export function syncArbiLiveOverlay(): void {
  const enabled = isArbiLiveOverlayEnabled(ctx.overlaySettings);
  if (!enabled) {
    liveDismissed = false;
    if (liveShown) {
      leaveLiveMode();
      hideArbiSummary();
    }
  }
  const needed = enabled || liveWatchers.size > 0;
  if (needed && !liveTimer) {
    liveTimer = setInterval(tickArbiLive, LIVE_REFRESH_MS);
    if (typeof liveTimer.unref === "function") liveTimer.unref();
  } else if (!needed && liveTimer) {
    clearInterval(liveTimer);
    liveTimer = null;
  }
}

/** The live tab opened or closed in a renderer; opening answers with the run so far. */
function setLiveWatch(
  sender: LiveWatcher & { id: number },
  watching: boolean,
): ArbiLiveTabPayload | null {
  if (!watching) {
    liveWatchers.delete(sender.id);
    syncArbiLiveOverlay();
    return null;
  }
  liveWatchers.set(sender.id, sender);
  watchersToldIdle = false;
  syncArbiLiveOverlay();
  return livePayloadFor(squadArbiStats(true));
}

/** The summary setting turned off: a finished run's card goes, a live one stays. */
export function hideArbiSummaryUnlessLive(): void {
  if (!liveShown) hideArbiSummary();
}

export function maybeShowArbiSummary(run: ArbiRunRecord): void {
  if (!isArbiSummaryOverlayEnabled(ctx.overlaySettings)) return;
  const payload = buildArbiSummaryPayload(run, getArbiTierMap());
  if (!payload) return;
  shownRunId = run.id;
  if (liveShown) leaveLiveMode();

  log.info(
    `[ArbiSummary] showing overlay for ${payload.id} (${payload.node}, ${payload.rotations} rotations)`,
  );
  arbiSummaryWindowsController.createOverlayWindow();
  arbiSummaryWindowsController.sendOverlayEvent(ARBI_SUMMARY_DATA, payload);
  arbiSummaryWindowsController.scheduleOverlayAutoHide(AUTO_HIDE_MS);
}

export function getArbiSummaryPlacementRect() {
  return arbiSummaryWindowsController.getOverlayBoundsForActiveDisplay();
}

export function positionArbiSummaryWindow(): void {
  arbiSummaryWindowsController.positionOverlayWindow(arbiSummaryWindowsController.getAnchorMeta());
}

export function configureOverlaySettingsPersistence(persist: () => void): void {
  persistOverlaySettings = persist;
}

export function register(): void {
  onAuthorized(ARBI_SUMMARY_READY, assertArbiSummarySender, (event) => {
    arbiSummaryWindowsController.markRendererReady(event.sender.id);
  });

  onAuthorized(ARBI_SUMMARY_CLOSE, assertArbiSummarySender, () => {
    if (liveShown) {
      leaveLiveMode();
      liveDismissed = true;
    }
    hideArbiSummary();
  });
  syncArbiLiveOverlay();

  handleAuthorized(ARBI_LIVE_WATCH, assertMainRendererSender, (event, watching: unknown) =>
    setLiveWatch(event.sender, watching === true),
  );

  onAuthorized(ARBI_SUMMARY_OPEN_DETAILS, assertArbiSummarySender, (_event, rawRunId: unknown) => {
    const runId = typeof rawRunId === "string" ? rawRunId : "";
    hideArbiSummary();

    const main = ctx.mainWindow;
    if (!main || main.isDestroyed()) return;
    if (main.isMinimized()) main.restore();
    main.show();
    main.focus();
    if (runId) main.webContents.send(ARBI_OPEN_RUN, runId);
  });
}
