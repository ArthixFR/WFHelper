import path from "node:path";

import { BrowserWindow, app, screen } from "electron";

import ctx from "./context";
import {
  assertAppOverlaySender,
  onAuthorized,
  registerPopoutWebContents,
  unregisterPopoutWebContents,
} from "./ipcSecurity";
import { createAppOverlayPresenter } from "./overlay/appOverlayPresenter";
import { createOverlayWindowsController } from "./overlay/windows";
import {
  canRaiseOverlayWindows,
  registerZOrderSubscriber,
  returnFocusToWarframe,
  syncOverlayWindowZOrder,
  syncUnfocusHide,
} from "./overlay/zOrder";
import { APP_OVERLAY_HIDE } from "../config/shared/ipcChannels";
import { overlaysStartInteractive } from "../config/runtime/overlaySettings";
import { createJsonCache } from "../services/jsonCache";
import { withScope } from "../services/logger";
import { hardenBrowserWindowNavigation } from "../services/windowSecurity";

const log = withScope("appOverlay");

const APP_ROOT = app.getAppPath();
const APP_OVERLAY_FILE = path.join(APP_ROOT, "renderer", "dist", "index.html");
// Logical size; the overlay zoom for the game's display scales it like the other overlays.
const WIN_W = 1100;
const WIN_H = 720;
const MIN_SIZE = { width: 720, height: 480 };

interface SavedBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

const boundsCache = createJsonCache<SavedBounds>("app-overlay-window.json", (parsed) => {
  if (!parsed || typeof parsed !== "object") return null;
  const raw = parsed as Record<string, unknown>;
  const values = [raw.x, raw.y, raw.width, raw.height];
  if (!values.every((value) => typeof value === "number" && Number.isFinite(value))) return null;
  const [x, y, width, height] = values.map((value) => Math.round(value as number));
  if (width < MIN_SIZE.width || height < MIN_SIZE.height) return null;
  return { x, y, width, height };
});

// A saved position can name a monitor that is gone, so it is pulled back inside one.
function applySavedBounds(win: BrowserWindow): void {
  const saved = boundsCache.read();
  if (!saved) return;
  const area = screen.getDisplayMatching(saved).workArea;
  const width = Math.min(saved.width, area.width);
  const height = Math.min(saved.height, area.height);
  win.setBounds({
    x: Math.min(Math.max(saved.x, area.x), area.x + area.width - width),
    y: Math.min(Math.max(saved.y, area.y), area.y + area.height - height),
    width,
    height,
  });
}

function rememberBounds(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  boundsCache.write(win.getBounds());
}

const appOverlayWindowsController = createOverlayWindowsController({
  app,
  BrowserWindow,
  screen,
  ctx,
  getOverlayWindow: () => ctx.appOverlayWindow,
  setOverlayWindow: (window) => {
    ctx.appOverlayWindow = window;
  },
  getOverlayInteractiveMode: () => presenter.isInteractive(),
  setOverlayInteractiveModeState: () => {},
  log,
  hardenBrowserWindowNavigation,
  overlayWindowFile: APP_OVERLAY_FILE,
  fileSearch: "appOverlay=1",
  // The full app bundle needs the main preload, not an overlay one.
  preloadFileName: "preload.js",
  windowLabel: "app overlay window",
  windowTitle: "WFHelper In-Game",
  placement: "center",
  windowWidth: WIN_W,
  windowHeight: WIN_H,
  minWindowWidth: MIN_SIZE.width,
  minWindowHeight: MIN_SIZE.height,
  transparent: false,
  hasShadow: true,
  canRaise: canRaiseOverlayWindows,
  onWindowCreated: (win) => {
    const webContentsId = win.webContents.id;
    // Same bundle and preload as a popout, so it gets the same trust.
    registerPopoutWebContents(webContentsId);
    win.setMinimumSize(MIN_SIZE.width, MIN_SIZE.height);
    win.webContents.on("did-finish-load", () => {
      appOverlayWindowsController.markRendererReady(webContentsId);
    });
    win.on("moved", () => rememberBounds(win));
    win.on("resized", () => rememberBounds(win));
    win.once("closed", () => unregisterPopoutWebContents(webContentsId));
  },
});

const presenter = createAppOverlayPresenter({
  windows: appOverlayWindowsController,
  hasWindow: () => !!ctx.appOverlayWindow && !ctx.appOverlayWindow.isDestroyed(),
  startInteractive: () => overlaysStartInteractive(ctx.overlaySettings, process.platform),
  returnFocusToGame: () => {
    returnFocusToWarframe();
  },
  onCreated: () => {
    const win = ctx.appOverlayWindow;
    if (win && !win.isDestroyed()) applySavedBounds(win);
  },
  log,
});

registerZOrderSubscriber({
  isActive: presenter.isShown,
  sync: (warframeFocused, foreground) => {
    syncUnfocusHide("app overlay", [appOverlayWindowsController], warframeFocused, foreground);
    const keepRaised =
      process.platform === "win32"
        ? canRaiseOverlayWindows()
        : warframeFocused || presenter.isInteractive();
    syncOverlayWindowZOrder(appOverlayWindowsController, ctx.appOverlayWindow, keepRaised);
  },
});

export const toggleAppOverlay = presenter.toggle;
export const isAppOverlayShown = presenter.isShown;
export const isAppOverlayInteractive = presenter.isInteractive;
export const setAppOverlayInteractive = presenter.setInteractive;

/** The game closed or the hotkey was turned off: nothing may stay over the desktop. */
export function hideAppOverlay(source: string): void {
  if (presenter.isShown()) presenter.hide(source);
}

export function register(): void {
  onAuthorized(APP_OVERLAY_HIDE, assertAppOverlaySender, () => hideAppOverlay("close-button"));
}
