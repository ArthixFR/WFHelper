// In-game card with the running mission's loot table, at mission start and at each
// payout, which then hides itself. The same window lists the missions for Simaris'
// synthesis target when the player accepts it, which only happens outside missions.
// Passive and click-through; the interaction hotkey unlocks it.

import path from "node:path";

import { BrowserWindow, app, screen } from "electron";

import ctx from "./context";
import { addInventoryListener, getLoadedInventoryModifiedAt } from "./inventoryIpc";
import { assertLootRotationSender, onAuthorized } from "./ipcSecurity";
import {
  createOverlayWindowBoundsChangeHandler,
  createOverlayWindowsController,
} from "./overlay/windows";
import { registerZOrderSubscriber, returnFocusToWarframe, syncUnfocusHide } from "./overlay/zOrder";
import {
  LOOT_ROTATION_CLOSE,
  LOOT_ROTATION_DATA,
  LOOT_ROTATION_INTERACTION,
  LOOT_ROTATION_READY,
} from "../config/shared/ipcChannels";
import {
  isLootRotationOverlayEnabled,
  isSynthesisOverlayEnabled,
  normalizeLootRotationSeconds,
  OVERLAY_SETTINGS_DEFAULTS,
  overlaysStartInteractive,
} from "../config/runtime/overlaySettings";
import { normalizeErrorMessage } from "../config/shared/errors";
import type { SynthesisTarget } from "../config/shared/synthesisTypes";
import * as dropData from "../services/dropData";
import { localizeDropItem } from "../services/dropLocalize";
import { addLineListener } from "../services/eeLogMonitor";
import {
  createDbwinEchoGate,
  createEndlessRotationParser,
  type EndlessParserEvent,
  type EndlessRotationEvent,
  type MissionReadyEvent,
} from "../services/endlessRotationParser";
import { lookupItemByNameOrSlug } from "../services/itemDatabase";
import { withScope } from "../services/logger";
import {
  buildLootRotationPayload,
  buildMissionStartPayload,
  payloadRewards,
  type LootRotationPayload,
} from "../services/lootRotation";
import {
  englishMissionName,
  learnNodeLabel,
  loadRegionTranslation,
  nodeLabel,
} from "../services/regionNames";
import { createPayoutMerger, payoutToShare, type SharedPayout } from "../services/squadPayout";
import { squadShare } from "../services/squadShare";
import { createSynthesisAnnouncer } from "../services/synthesisTargets";
import { hardenBrowserWindowNavigation } from "../services/windowSecurity";
import { fetchPriceBySlug, getCachedPriceBySlug } from "../services/wfmStatsPrice";

const log = withScope("lootRotationOverlay");

const WINDOW_FILE = path.join(app.getAppPath(), "renderer", "loot-rotation-overlay.html");
const WIN_W = 340;
// Tall enough for a disruption's two or three rotation lists; the panel only paints
// its content's height, the rest of the window stays transparent.
const WIN_H = 560;
/** Back to passive after a look: a shorter stay before it goes, never longer than set. */
const PASSIVE_REHIDE_MS = 15_000;
const MAX_PRICED_ITEMS = 12;

let interactive = false;
/** The player closed the last card before its time. */
let dismissed = false;
/** How long the card on screen was set to stay; 0 keeps it until the next one. */
let currentHideAfterMs = 0;
/** The loot card on screen; null while the window shows the synthesis card. */
let currentPayload: LootRotationPayload | null = null;
let payloadToken = 0;
let unsubscribeLines: (() => void) | null = null;
let unsubscribeInventory: (() => void) | null = null;
let persistOverlaySettings: (() => void) | null = null;

// Position and size live with the other overlays' in the overlay settings, so the
// editor, the size slider and the placement step all apply to this card.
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
  getOverlayWindow: () => ctx.lootRotationWindow,
  setOverlayWindow: (window) => {
    ctx.lootRotationWindow = window;
  },
  getOverlayInteractiveMode: () => interactive,
  setOverlayInteractiveModeState: (enabled) => {
    interactive = enabled;
  },
  log,
  hardenBrowserWindowNavigation,
  overlayWindowFile: WINDOW_FILE,
  windowLabel: "loot rotation window",
  windowTitle: "WFHelper Mission Rewards",
  // Shares the arbitration summary's preload, which exposes both bridges.
  preloadFileName: "preload-arbi.js",
  placement: "top-left",
  topOffset: 240,
  displayMode: "primary",
  windowWidth: WIN_W,
  windowHeight: WIN_H,
  minWindowWidth: 260,
  minWindowHeight: 220,
  transparent: true,
  hasShadow: false,
  windowStateKey: "lootRotation",
  onWindowBoundsChanged: rememberOverlayWindowBounds,
});

registerZOrderSubscriber({
  isActive: () => controller.isOverlayWindowVisible() || controller.isHiddenByUnfocus(),
  sync: (warframeFocused, foreground) => {
    syncUnfocusHide("loot rotation", [controller], warframeFocused, foreground);
  },
});

function pushInteraction(): void {
  const hotkey =
    ctx.overlaySettings.interactionHotkeyEnabled !== false
      ? String(ctx.overlaySettings.interactionHotkey || "")
      : "";
  controller.sendOverlayEvent(LOOT_ROTATION_INTERACTION, { interactive, hotkey });
}

export function isLootRotationShown(): boolean {
  return controller.isOverlayWindowVisible() || controller.isHiddenByUnfocus();
}

export function isLootRotationInteractive(): boolean {
  return interactive;
}

export function isLootRotationWindow(win: BrowserWindow | null): boolean {
  return !!win && !!ctx.lootRotationWindow && win === ctx.lootRotationWindow;
}

/** Called by the interaction hotkey; the caller hands focus back to the game. */
export function setLootRotationInteractive(next: boolean, options: { focus?: boolean } = {}): void {
  if (!isLootRotationShown()) return;
  controller.restoreAfterUnfocus();
  interactive = next;
  controller.setOverlayInteractiveMode(next, options);
  if (next || currentHideAfterMs === 0) controller.clearOverlayAutoHideTimer();
  else controller.scheduleOverlayAutoHide(Math.min(PASSIVE_REHIDE_MS, currentHideAfterMs));
  pushInteraction();
}

function hideLootRotation(source: string): void {
  const wasShown = isLootRotationShown();
  const wasInteractive = interactive;
  controller.clearOverlayAutoHideTimer();
  interactive = false;
  controller.setOverlayInteractiveMode(false);
  // Before the hide: the game only takes focus back from one of our windows.
  if (wasInteractive) returnFocusToWarframe();
  // The page keeps its last state while hidden; it must not come back interactive.
  pushInteraction();
  controller.hideOverlayWindow();
  if (wasShown) log.info(`[LootRotation] hidden via ${source}`);
}

/** Hides the card on screen once its own setting is off. */
export function applyLootRotationSettings(): void {
  const enabled = currentPayload
    ? isLootRotationOverlayEnabled(ctx.overlaySettings)
    : isSynthesisOverlayEnabled(ctx.overlaySettings);
  if (!enabled) hideLootRotation("settings");
}

interface SynthesisCard {
  phase: "synthesis";
  target: SynthesisTarget;
}

function show(payload: LootRotationPayload | SynthesisCard, hideAfterMs: number): void {
  if (!isLootRotationShown()) {
    interactive = overlaysStartInteractive(ctx.overlaySettings, process.platform);
  }
  currentPayload = payload.phase === "synthesis" ? null : payload;
  currentHideAfterMs = hideAfterMs;
  dismissed = false;
  controller.createOverlayWindow();
  controller.sendOverlayEvent(LOOT_ROTATION_DATA, payload);
  pushInteraction();
  if (interactive || hideAfterMs === 0) controller.clearOverlayAutoHideTimer();
  else controller.scheduleOverlayAutoHide(hideAfterMs);
}

/** The player's display time for a card kind, in ms; 0 keeps it up. */
function cardDurationMs(phase: LootRotationPayload["phase"]): number {
  const settings = ctx.overlaySettings;
  const seconds =
    phase === "start"
      ? normalizeLootRotationSeconds(
          settings.lootRotationStartSeconds,
          OVERLAY_SETTINGS_DEFAULTS.lootRotationStartSeconds,
        )
      : normalizeLootRotationSeconds(
          settings.lootRotationRotationSeconds,
          OVERLAY_SETTINGS_DEFAULTS.lootRotationRotationSeconds,
        );
  return seconds * 1_000;
}

function regionLabel(nodeId: string): string | null {
  const label = nodeLabel(loadRegionTranslation(), nodeId);
  return label && label !== nodeId ? label : null;
}

function tradableSlug(itemName: string): string | null {
  const found = lookupItemByNameOrSlug(itemName, null);
  return found?.item.tradable ? found.item.name : null;
}

/** Prices arrive after the card is up; it is resent once, if still the one shown. */
async function fillPrices(token: number): Promise<void> {
  const payload = currentPayload;
  if (!payload) return;
  const rewards = payloadRewards(payload);
  const slugs = [...new Set(rewards.map((r) => r.slug).filter((s): s is string => !!s))];
  const missing = slugs.filter((slug) => getCachedPriceBySlug(slug) === null);
  if (missing.length === 0) return;
  const results = await Promise.all(
    missing.slice(0, MAX_PRICED_ITEMS).map(async (slug) => [slug, await fetchPriceBySlug(slug)]),
  );
  if (token !== payloadToken || currentPayload !== payload || !isLootRotationShown()) return;
  const prices = new Map(results as Array<[string, number | null]>);
  currentPayload = {
    ...payload,
    sections: payload.sections.map((section) => ({
      ...section,
      rewards: section.rewards.map((reward) =>
        reward.slug && prices.get(reward.slug) != null
          ? { ...reward, price: prices.get(reward.slug) ?? null }
          : reward,
      ),
    })),
  };
  controller.sendOverlayEvent(LOOT_ROTATION_DATA, currentPayload);
}

function present(payload: LootRotationPayload): void {
  const hideAfterMs = cardDurationMs(payload.phase);
  for (const reward of payloadRewards(payload)) {
    if (reward.slug) reward.price = getCachedPriceBySlug(reward.slug);
  }
  const token = ++payloadToken;
  show(payload, hideAfterMs);
  void fillPrices(token).catch((err) =>
    log.warn("[LootRotation] price fetch failed:", normalizeErrorMessage(err)),
  );
}

function describeSections(payload: LootRotationPayload): string {
  return payload.sections
    .map((section) => `${section.rotation ?? "single"}:${section.rewards.length}`)
    .join(" ");
}

function overlayEnabled(): boolean {
  if (isLootRotationOverlayEnabled(ctx.overlaySettings)) return true;
  log.info("[LootRotation] overlay disabled in settings, nothing shown");
  return false;
}

async function onMissionReady(event: MissionReadyEvent): Promise<void> {
  if (!overlayEnabled()) return;
  await dropData.ensureLoaded();
  const payload = buildMissionStartPayload(event, {
    regionLabel,
    tradableSlug,
    localizedItem: localizeDropItem,
    englishMissionName,
  });
  if (!payload) {
    log.info(
      `[LootRotation] no WFCD mission table for node=${event.nodeId} name="${event.missionName ?? ""}", nothing shown`,
    );
    return;
  }
  log.info(
    `[LootRotation] mission start card: ${payload.node} table "${payload.place}" ${describeSections(payload)}`,
  );
  present(payload);
}

async function onRotationComplete(event: EndlessRotationEvent): Promise<void> {
  if (!overlayEnabled()) return;
  await dropData.ensureLoaded();
  const payload = buildLootRotationPayload(event, {
    regionLabel,
    tradableSlug,
    localizedItem: localizeDropItem,
    englishMissionName,
  });
  if (payload.place) {
    log.info(
      `[LootRotation] ${payload.node}: table "${payload.place}" next ${payload.next}, ${describeSections(payload)}`,
    );
  } else {
    log.warn(
      `[LootRotation] no WFCD rotation table for node=${event.nodeId ?? "?"} name="${event.missionName ?? ""}" (label ${payload.node})`,
    );
  }
  present(payload);
}

function presentSynthesis(target: SynthesisTarget): void {
  if (!isSynthesisOverlayEnabled(ctx.overlaySettings)) {
    log.info("[LootRotation] synthesis card disabled in settings, nothing shown");
    return;
  }
  log.info(`[LootRotation] synthesis card: ${target.tag}, ${target.missions.length} mission(s)`);
  const seconds = normalizeLootRotationSeconds(
    ctx.overlaySettings.synthesisSeconds,
    OVERLAY_SETTINGS_DEFAULTS.synthesisSeconds,
  );
  show({ phase: "synthesis", target }, seconds * 1_000);
}

const synthesis = createSynthesisAnnouncer({
  inventory: () => ({
    data: ctx.currentInventoryData,
    modifiedAt: getLoadedInventoryModifiedAt(),
  }),
  now: () => Date.now(),
  present: presentSynthesis,
});

function onParserEvent(event: EndlessParserEvent): void {
  switch (event.type) {
    case "mission-start":
      log.info(
        `[LootRotation] mission start node=${event.nodeId ?? "?"} name="${event.missionName ?? ""}"`,
      );
      synthesis.onMissionStart();
      payouts.reset();
      // Warm the drop tables while the mission loads, not at the first payout.
      void dropData.ensureLoaded().catch(() => {});
      return;
    case "mission-type":
      log.info(`[LootRotation] mission type ${event.missionTypeRaw} -> ${event.kind}`);
      return;
    case "mission-ready":
      // Before the overlay check: the mission history names the node from it too.
      learnNodeLabel(event);
      payouts.reset(event);
      void onMissionReady(event).catch((err) =>
        log.warn("[LootRotation] could not show the mission table:", normalizeErrorMessage(err)),
      );
      return;
    case "mission-end":
      log.info(`[LootRotation] mission end (${event.reason})`);
      payouts.reset();
      hideLootRotation(`mission-${event.reason}`);
      return;
    case "diagnostic":
      // Excavation markers are unconfirmed; these lines are what to pin them on.
      log.info(`[LootRotation] excavation line: ${event.message}`);
      return;
    case "rotation-complete": {
      const payout = payoutToShare(event);
      if (payout) squadShare.publishPayout(payout);
      if (payouts.own(event)) presentRotation(event);
    }
  }
}

const payouts = createPayoutMerger();

function presentRotation(event: EndlessRotationEvent): void {
  log.info(
    `[LootRotation] ${event.kind} payout #${event.completed} via ${event.trigger}: rotation ${event.finished ?? "?"} done, next ${event.next}` +
      (event.conduits !== null ? ` (${event.conduits} conduit(s))` : ""),
  );
  void onRotationComplete(event).catch((err) =>
    log.warn("[LootRotation] could not show the rotation:", normalizeErrorMessage(err)),
  );
}

/** A payout from the app of the friend who hosts: it completes the card this player's own
 *  log brought up, or brings it up where that log says nothing. */
export function addSharedPayout(payout: SharedPayout, from: string): void {
  const shared = payouts.shared(payout, from);
  // A card the player closed in the meantime stays closed; one still on its way up does not.
  if (!shared || (shared.completes && dismissed)) return;
  presentRotation(shared.event);
}

const parser = createEndlessRotationParser();
const acceptLine = createDbwinEchoGate();

function onEeLogLine(line: string, source: "dbwin" | "file"): void {
  if (!acceptLine(line, source)) return;
  if (synthesis.onLine(line)) return;
  for (const event of parser.feedLine(line)) onParserEvent(event);
}

export function configureOverlaySettingsPersistence(persist: () => void): void {
  persistOverlaySettings = persist;
}

export function getLootRotationPlacementRect() {
  return controller.getOverlayBoundsForActiveDisplay();
}

export function positionLootRotationWindow(): void {
  controller.positionOverlayWindow(controller.getAnchorMeta());
}

/** Theme and language pushes reach this window with the other overlays. */
export function sendToLootRotationWindow(channel: string, payload: unknown): void {
  controller.sendOverlayEvent(channel, payload);
}

export function register(): void {
  unsubscribeLines?.();
  unsubscribeLines = addLineListener(onEeLogLine);
  unsubscribeInventory?.();
  unsubscribeInventory = addInventoryListener(() => synthesis.onInventory());

  onAuthorized(LOOT_ROTATION_READY, assertLootRotationSender, (event) => {
    controller.markRendererReady(event.sender.id);
  });
  onAuthorized(LOOT_ROTATION_CLOSE, assertLootRotationSender, () => {
    dismissed = true;
    hideLootRotation("close-button");
  });
}
