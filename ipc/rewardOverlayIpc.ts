import { getOverlayDescriptor } from "../config/shared/overlayLayout";
import fs from "node:fs";
import path from "node:path";
import { BrowserWindow, screen, app } from "electron";
import ctx from "./context";
import {
  assertMainRendererSender,
  assertOverlayRendererSender,
  handleAuthorized,
  onAuthorized,
} from "./ipcSecurity";
import { createOverlayScanController } from "./overlay/scan";
import { createRewardWatch, type WatchedCard } from "./overlay/rewardWatch";
import { createRelicSelectionController } from "./overlay/relicSelection";
import {
  canRaiseOverlayWindows,
  registerZOrderSubscriber,
  returnFocusToWarframe,
  syncUnfocusHide,
  syncOverlayWindowZOrder,
} from "./overlay/zOrder";
import {
  createOverlayWindowBoundsChangeHandler,
  createOverlayWindowsController,
} from "./overlay/windows";
import { isRivenInteractiveMode } from "./rivenOverlayIpc";
import { withScope } from "../services/logger";
import { hardenBrowserWindowNavigation } from "../services/windowSecurity";
import { userDataPath } from "../services/userDataPath";

import { isNativeWayland } from "../services/linuxDisplayBackend";
import * as relicService from "../services/relicService";
import {
  captureSourceMeta,
  detectRelicSelectionEra,
  readSelectedRewardCard,
  scanRewardsDetailed,
} from "../services/rewardScanner";
import { resolveWarframeUiScale } from "../services/eeLogPath";
import { fetchPriceBySlug, getCachedPriceBySlug } from "../services/wfmStatsPrice";
import * as warframeStatus from "../services/warframeStatus";
import {
  isRelicRecommendationOverlayEnabled,
  isRelicRewardsOverlayEnabled,
  overlaysStartInteractive,
  REFERENCE_WARFRAME_UI_SCALE,
} from "../config/runtime/overlaySettings";
import type { RelicPlanOverlay } from "../config/shared/relicPlan";
import {
  OVERLAY_CLOSE,
  OVERLAY_GET_PRICE,
  OVERLAY_INTERACTION_MODE,
  OVERLAY_GET_DRAG_HINT,
  OVERLAY_GET_REWARD_PREFERENCES,
  TOGGLE_OVERLAY,
  SIMULATE_RELIC_TRIGGER,
  OVERLAY_PUSH_RELIC_FILTERS,
  RELIC_REWARD_CONTENT_HEIGHT,
} from "../config/shared/ipcChannels";
import { REWARD_OVERLAY_CANVAS } from "../config/shared/rewardOverlayLayout";
import { normalizeRewardBestPick } from "../config/shared/rewardBestPick";

const log = withScope("rewardOverlayIpc");

let persistOverlaySettings: (() => boolean) | null = null;
const rememberOverlayWindowBounds = createOverlayWindowBoundsChangeHandler({
  ctx,
  save: () => {
    persistOverlaySettings?.();
  },
});

const rewardScanner = {
  captureSourceMeta,
  detectRelicSelectionEra,
  scanRewardsDetailed,
};

const wfmStatsPrice = {
  fetchPriceBySlug,
  getCachedPriceBySlug,
};

const APP_ROOT = app.getAppPath();
const OVERLAY_WINDOW_FILE = path.join(APP_ROOT, "renderer", "overlay.html");
const PRICE_CACHE_FILE = userDataPath("snapshot-cache.json");

export const rewardWindowsController = createOverlayWindowsController({
  app,
  BrowserWindow,
  screen,
  ctx,
  log,
  hardenBrowserWindowNavigation,
  overlayWindowFile: OVERLAY_WINDOW_FILE,
  // fits a card whose set-part chips (30px icons) wrap to two rows + best bar
  windowHeight: REWARD_OVERLAY_CANVAS.height,
  // The window hugs shorter cards too, so a spot saved low on the screen is not pushed up
  // to make room for an empty band under them.
  minContentHeight: 0,
  windowTitle: "WFHelper Relic Rewards",
  windowStateKey: "reward",
  onWindowBoundsChanged: rememberOverlayWindowBounds,
  onPresentationEnd: () => endOverlayInteractionWhenIdle(),
  canRaise: canRaiseOverlayWindows,
});

export const plannerWindowsController = createOverlayWindowsController({
  app,
  BrowserWindow,
  screen,
  ctx,
  getOverlayWindow: () => ctx.plannerOverlayWindow,
  setOverlayWindow: (window) => {
    ctx.plannerOverlayWindow = window;
  },
  getOverlayInteractiveMode: () => ctx.overlayInteractiveMode,
  setOverlayInteractiveModeState: (enabled) => {
    ctx.overlayInteractiveMode = !!enabled;
  },
  log,
  hardenBrowserWindowNavigation,
  overlayWindowFile: OVERLAY_WINDOW_FILE,
  placement: "top-right",
  windowWidth: getOverlayDescriptor("planner").canvas.width,
  windowHeight: getOverlayDescriptor("planner").canvas.height,
  fileSearch: "mode=planner",
  transparent: true,
  windowTitle: "WFHelper Relic Planner",
  windowStateKey: "planner",
  onWindowBoundsChanged: rememberOverlayWindowBounds,
  onPresentationEnd: () => endOverlayInteractionWhenIdle(),
  canRaise: canRaiseOverlayWindows,
});

const unfocusHideControllers = [rewardWindowsController, plannerWindowsController];

function isRewardPairShown(): boolean {
  return unfocusHideControllers.some(
    (controller) => controller.isOverlayWindowVisible() || controller.isHiddenByUnfocus(),
  );
}

export function pushOverlayInteractionMode(): void {
  const payload = { interactive: !!ctx.overlayInteractiveMode };
  for (const controller of unfocusHideControllers) {
    controller.sendOverlayEvent(OVERLAY_INTERACTION_MODE, payload);
  }
}

function resetOverlayInteraction(source: string): void {
  const start = overlaysStartInteractive(ctx.overlaySettings, process.platform);
  if (ctx.overlayInteractiveMode === start) return;
  ctx.overlayInteractiveMode = start;
  for (const controller of unfocusHideControllers) controller.setOverlayInteractiveMode(start);
  if (!start && !isRivenInteractiveMode()) returnFocusToWarframe();
  pushOverlayInteractionMode();
  log.info(`[OverlayInteraction] mode=${start ? "interactive" : "passive"} source=${source}`);
}

function endOverlayInteractionWhenIdle(): void {
  if (!isRewardPairShown()) resetOverlayInteraction("dismissed");
}

function presentPairOverlay(
  controller: typeof rewardWindowsController,
  pushOverlayThemeVars: () => void,
  place: () => void = () => controller.createOverlayWindow(),
): void {
  if (!isRewardPairShown()) resetOverlayInteraction("new-overlay");
  place();
  controller.setOverlayInteractiveMode(ctx.overlayInteractiveMode);
  pushOverlayInteractionMode();
  pushOverlayThemeVars();
}

registerZOrderSubscriber({
  isActive: isRewardPairShown,
  sync: (warframeFocused, foreground) => {
    syncUnfocusHide("reward overlays", unfocusHideControllers, warframeFocused, foreground);
    // A click on an interactive overlay takes focus from the game on linux.
    const keepRaised =
      process.platform === "win32"
        ? canRaiseOverlayWindows()
        : warframeFocused || ctx.overlayInteractiveMode;
    syncOverlayWindowZOrder(rewardWindowsController, ctx.overlayWindow, keepRaised);
    syncOverlayWindowZOrder(plannerWindowsController, ctx.plannerOverlayWindow, keepRaised);
  },
});

/** The relic plan registers itself here: it needs these windows, not the other way round. */
interface RelicPlanSource {
  overlayPlan: (era: string | null) => RelicPlanOverlay | null;
  isActive: () => boolean;
  onOpened: (cards: readonly WatchedCard[], selected: number | null) => void;
}

let relicPlanSource: RelicPlanSource | null = null;

export function setRelicPlanSource(source: RelicPlanSource): void {
  relicPlanSource = source;
}

function gameUiScale(): number {
  const fromGame =
    ctx.overlaySettings.warframeUiScaleAuto !== false ? resolveWarframeUiScale() : null;
  return fromGame ?? (Number(ctx.overlaySettings.warframeUiScale) || REFERENCE_WARFRAME_UI_SCALE);
}

const rewardWatch = createRewardWatch({
  log,
  isWanted: () => relicPlanSource?.isActive() === true,
  readSelected: (count) => readSelectedRewardCard(count, gameUiScale()),
  onDone: (cards, selected) => relicPlanSource?.onOpened(cards, selected),
});

let scanController = createOverlayScanController({
  log,
  rewardScanner,
  watch: rewardWatch,
  ctx,
  windows: rewardWindowsController,
  warframeStatus,
});

const relicSelectionController = createRelicSelectionController({
  log,
  ctx,
  windows: plannerWindowsController,
  relicService,
  rewardScanner,
  wfmStatsPrice,
  warframeStatus,
  fs,
  cacheFilePath: PRICE_CACHE_FILE,
  relicPlan: (era) => relicPlanSource?.overlayPlan(era) ?? null,
});

/** The relic screen is up and its plan moved on. */
export function refreshRelicPlan(): void {
  if (plannerWindowsController.isOverlayWindowVisible()) relicSelectionController.refreshPlan();
}

export function configureOverlaySettingsPersistence(persist: () => boolean): void {
  persistOverlaySettings = persist;
}

export function warmPlannerOverlayWindow(): void {
  if (!isRelicRecommendationOverlayEnabled(ctx.overlaySettings)) return;
  if (ctx.plannerOverlayWindow && !ctx.plannerOverlayWindow.isDestroyed()) return;
  plannerWindowsController.createOverlayWindow({ show: false });
}

export function onRelicRewardTrigger(
  source: string,
  stalenessMs: number,
  pushOverlayThemeVars: () => void,
  bringOverlayToWarframeDisplayIfAvailable: () => Promise<void>,
): void {
  if (!isRelicRewardsOverlayEnabled(ctx.overlaySettings)) {
    log.info(`[OverlayRoute] reward overlay disabled; source=${source}`);
    if (source === "eelog" && relicPlanSource?.isActive()) {
      void scanController.scanForWatch(stalenessMs);
    }
    return;
  }
  log.info(`[OverlayRoute] trigger=reward source=${source}`);
  void bringOverlayToWarframeDisplayIfAvailable();
  // An EE.log trigger shows the card with its own result only: shown now it repaints the
  // last round's cards, and the capture 650 ms later reads them back as this round's.
  presentPairOverlay(rewardWindowsController, pushOverlayThemeVars, () =>
    rewardWindowsController.createOverlayWindow({ show: source !== "eelog" }),
  );
  scanController.onRelicRewardTrigger(source, stalenessMs);
}

export function notifyRewardUiReady(): void {
  scanController.notifyRewardUiReady();
}

export function notifyRewardScreenClosed(stalenessMs: number): void {
  scanController.notifyRewardScreenClosed(stalenessMs);
}

export function onRelicSelectionTrigger(
  source: string,
  pushOverlayThemeVars: () => void,
  bringOverlayToWarframeDisplayIfAvailable: () => Promise<void>,
): void {
  if (!isRelicRecommendationOverlayEnabled(ctx.overlaySettings)) {
    log.info(`[OverlayRoute] planner overlay disabled; source=${source}`);
    return;
  }
  log.info(`[OverlayRoute] trigger=planner source=${source}`);
  void bringOverlayToWarframeDisplayIfAvailable();
  presentPairOverlay(plannerWindowsController, pushOverlayThemeVars);
  void relicSelectionController.onRelicSelectionTrigger(source);
}

/** Planner rows cached from the previous relic database would outlive it by their TTL. */
export function onRelicDatabaseChanged(): void {
  relicSelectionController.onRelicDatabaseChanged();
}

export function setActiveMissionTag(tag: string): void {
  relicSelectionController.setActiveMissionTag?.(tag);
}

export function onRelicSelectionClose(): void {
  relicSelectionController.resetMissionTier?.();
  // Hide first even when nothing is on screen: a planner hidden for unfocus
  // would otherwise come back for a picker that no longer exists.
  const wasVisible = plannerWindowsController.isOverlayWindowVisible();
  plannerWindowsController.clearOverlayAutoHideTimer();
  plannerWindowsController.hideOverlayWindow();
  if (!wasVisible) return;
  log.info("[OverlayClose] planner closed via Dialog::SendResult");
}

export function register(pushOverlayThemeVars: () => void): void {
  onAuthorized(
    RELIC_REWARD_CONTENT_HEIGHT,
    assertOverlayRendererSender,
    (event, height: unknown) => {
      const reward = ctx.overlayWindow;
      if (!reward || reward.isDestroyed() || event.sender.id !== reward.webContents.id) return;
      if (typeof height !== "number" || !Number.isFinite(height) || height <= 0 || height > 10_000)
        return;
      rewardWindowsController.fitOverlayContentHeight(height);
    },
  );

  onAuthorized(OVERLAY_CLOSE, assertOverlayRendererSender, (event) => {
    rewardWindowsController.clearOverlayAutoHideTimer();
    plannerWindowsController.clearOverlayAutoHideTimer();
    relicSelectionController.suppressReopenForClose?.();

    const senderId = Number(event?.sender?.id || 0);
    if (
      ctx.plannerOverlayWindow &&
      !ctx.plannerOverlayWindow.isDestroyed() &&
      senderId === ctx.plannerOverlayWindow.webContents.id
    ) {
      plannerWindowsController.hideOverlayWindow();
    } else {
      rewardWindowsController.hideOverlayWindow();
    }
    if (isRewardPairShown()) resetOverlayInteraction("close-button");
  });

  handleAuthorized(OVERLAY_GET_DRAG_HINT, assertOverlayRendererSender, async () => {
    // Native Wayland delivers no global hotkeys, so only the Settings switch unlocks overlays.
    const viaSettings = isNativeWayland();
    return {
      hotkey:
        !viaSettings && ctx.overlaySettings.interactionHotkeyEnabled
          ? String(ctx.overlaySettings.interactionHotkey || "")
          : null,
      dismissed: ctx.overlaySettings.overlayDragHintDismissed === true,
      viaSettings,
    };
  });

  handleAuthorized(OVERLAY_GET_REWARD_PREFERENCES, assertOverlayRendererSender, async () => ({
    bestPick: normalizeRewardBestPick(ctx.overlaySettings.rewardBestPick),
  }));

  handleAuthorized(
    OVERLAY_GET_PRICE,
    assertOverlayRendererSender,
    async (_event, slug: unknown) => {
      if (typeof slug === "string") {
        const cached = wfmStatsPrice.getCachedPriceBySlug(slug);
        if (cached != null) return cached;
        const snapshot = relicSelectionController.getSnapshotPrice(slug);
        if (snapshot != null) return snapshot;
      }
      return wfmStatsPrice.fetchPriceBySlug(slug);
    },
  );

  onAuthorized(TOGGLE_OVERLAY, assertMainRendererSender, () => {
    if (!isRelicRewardsOverlayEnabled(ctx.overlaySettings)) return;
    rewardWindowsController.clearOverlayAutoHideTimer();
    if (!ctx.overlayWindow || ctx.overlayWindow.isDestroyed()) {
      presentPairOverlay(rewardWindowsController, pushOverlayThemeVars);
    } else if (rewardWindowsController.isOverlayWindowVisible()) {
      rewardWindowsController.hideOverlayWindow();
    } else {
      presentPairOverlay(rewardWindowsController, pushOverlayThemeVars, () =>
        rewardWindowsController.positionOverlayWindow(rewardWindowsController.getAnchorMeta()),
      );
      rewardWindowsController.showOverlayWindowInactive();
    }
  });

  onAuthorized(SIMULATE_RELIC_TRIGGER, assertMainRendererSender, () => {
    onRelicRewardTrigger("simulate", 0, pushOverlayThemeVars, async () => {});
  });

  onAuthorized(
    OVERLAY_PUSH_RELIC_FILTERS,
    assertMainRendererSender,
    (_event, rawFilters: unknown) => {
      relicSelectionController.setDesktopFilters(rawFilters);
    },
  );
}
