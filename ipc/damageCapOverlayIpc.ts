// Hits past the damage cap: an in-game card that comes up at each capped hit with
// the mission's count, record and latest hits, and the per-mission history the
// Missions tab shows. Passive and click-through like the other overlays; the
// interaction hotkey unlocks it.

import fs from "node:fs";
import path from "node:path";

import { BrowserWindow, app, screen } from "electron";

import ctx from "./context";
import {
  assertDamageCapSender,
  assertMainRendererSender,
  handleAuthorized,
  onAuthorized,
} from "./ipcSecurity";
import {
  createOverlayWindowBoundsChangeHandler,
  createOverlayWindowsController,
} from "./overlay/windows";
import { registerZOrderSubscriber, returnFocusToWarframe, syncUnfocusHide } from "./overlay/zOrder";
import { broadcastToRenderers } from "./popoutIpc";
import {
  DAMAGE_CAP_CLOSE,
  DAMAGE_CAP_DATA,
  DAMAGE_CAP_GET,
  DAMAGE_CAP_INTERACTION,
  DAMAGE_CAP_READY,
  DAMAGE_CAP_UPDATED,
} from "../config/shared/ipcChannels";
import {
  isDamageCapOverlayEnabled,
  normalizeLootRotationSeconds,
  OVERLAY_SETTINGS_DEFAULTS,
  overlaysStartInteractive,
} from "../config/runtime/overlaySettings";
import {
  DAMAGE_CAP,
  type DamageCapMission,
  type DamageCapState,
} from "../config/shared/damageCapTypes";
import { normalizeErrorMessage } from "../config/shared/errors";
import { createAvatarOwners, loggedInPlayer } from "../services/avatarOwners";
import { createDamageCapParser, type CappedHit } from "../services/damageCapParser";
import { createDamageCapTracker, reviveDamageCapHistory } from "../services/damageCapTracker";
import { addLineListener } from "../services/eeLogMonitor";
import { resolveEeLogPath } from "../services/eeLogPath";
import {
  createDbwinEchoGate,
  createEndlessRotationParser,
} from "../services/endlessRotationParser";
import { getAllItems, lookupItem } from "../services/itemDatabase";
import { createJsonCache } from "../services/jsonCache";
import { withScope } from "../services/logger";
import { loadRegionTranslation, nodeLabel } from "../services/regionNames";
import { squadShare, type HitReport } from "../services/squadShare";
import { hardenBrowserWindowNavigation } from "../services/windowSecurity";

const log = withScope("damageCapOverlay");

const WINDOW_FILE = path.join(app.getAppPath(), "renderer", "damage-cap-overlay.html");
const WIN_W = 300;
// Room for the header, the record and five hits; the rest stays transparent.
const WIN_H = 300;
/** Hits the card lists; the Missions tab shows them all. */
const CARD_HITS = 5;
/** Back to passive after a look: a shorter stay before it goes, never longer than set. */
const PASSIVE_REHIDE_MS = 15_000;

interface DamageCapCardPayload {
  node: string | null;
  count: number;
  maxBase: number;
  hits: DamageCapMission["hits"];
}

let interactive = false;
let currentHideAfterMs = 0;
let unsubscribeLines: (() => void) | null = null;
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
  getOverlayWindow: () => ctx.damageCapWindow,
  setOverlayWindow: (window) => {
    ctx.damageCapWindow = window;
  },
  getOverlayInteractiveMode: () => interactive,
  setOverlayInteractiveModeState: (enabled) => {
    interactive = enabled;
  },
  log,
  hardenBrowserWindowNavigation,
  overlayWindowFile: WINDOW_FILE,
  windowLabel: "damage cap window",
  windowTitle: "WFHelper Damage Cap",
  // Shares the arbitration summary's preload, which exposes this bridge too.
  preloadFileName: "preload-arbi.js",
  placement: "top-right",
  topOffset: 240,
  displayMode: "primary",
  windowWidth: WIN_W,
  windowHeight: WIN_H,
  minWindowWidth: 240,
  minWindowHeight: 160,
  transparent: true,
  hasShadow: false,
  windowStateKey: "damageCap",
  onWindowBoundsChanged: rememberOverlayWindowBounds,
});

registerZOrderSubscriber({
  isActive: () => controller.isOverlayWindowVisible() || controller.isHiddenByUnfocus(),
  sync: (warframeFocused, foreground) => {
    syncUnfocusHide("damage cap", [controller], warframeFocused, foreground);
  },
});

function regionLabel(nodeId: string): string | null {
  const label = nodeLabel(loadRegionTranslation(), nodeId);
  return label && label !== nodeId ? label : null;
}

/** Item names by the last segment of their unique name: an overflowed damage number
 *  only names "PrimeBoar", not "/Lotus/Weapons/Tenno/Shotgun/PrimeBoar". */
let namesByLeaf: Map<string, string> | null = null;

function itemName(sourceType: string): string | null {
  const exact = lookupItem(sourceType)?.name;
  if (exact) return exact;
  if (sourceType.includes("/")) return null;
  if (!namesByLeaf || namesByLeaf.size === 0) {
    namesByLeaf = new Map();
    for (const [uniqueName, item] of Object.entries(getAllItems())) {
      const leaf = uniqueName.slice(uniqueName.lastIndexOf("/") + 1);
      // The first entry wins: blueprints and parts share a leaf less often than not.
      if (item.name && !namesByLeaf.has(leaf)) namesByLeaf.set(leaf, item.name);
    }
  }
  return namesByLeaf.get(sourceType) ?? null;
}

const tracker = createDamageCapTracker({
  sourceLabel: itemName,
  nodeLabel: regionLabel,
  store: createJsonCache("damage-cap-history.json", reviveDamageCapHistory),
  onChange: () => broadcastToRenderers(DAMAGE_CAP_UPDATED, damageCapState()),
});

function damageCapState(): DamageCapState {
  return tracker.state();
}

function pushInteraction(): void {
  const hotkey =
    ctx.overlaySettings.interactionHotkeyEnabled !== false
      ? String(ctx.overlaySettings.interactionHotkey || "")
      : "";
  controller.sendOverlayEvent(DAMAGE_CAP_INTERACTION, { interactive, hotkey });
}

export function isDamageCapShown(): boolean {
  return controller.isOverlayWindowVisible() || controller.isHiddenByUnfocus();
}

export function isDamageCapInteractive(): boolean {
  return interactive;
}

export function isDamageCapWindow(win: BrowserWindow | null): boolean {
  return !!win && !!ctx.damageCapWindow && win === ctx.damageCapWindow;
}

/** Called by the interaction hotkey; the caller hands focus back to the game. */
export function setDamageCapInteractive(next: boolean, options: { focus?: boolean } = {}): void {
  if (!isDamageCapShown()) return;
  controller.restoreAfterUnfocus();
  interactive = next;
  controller.setOverlayInteractiveMode(next, options);
  if (next || currentHideAfterMs === 0) controller.clearOverlayAutoHideTimer();
  else controller.scheduleOverlayAutoHide(Math.min(PASSIVE_REHIDE_MS, currentHideAfterMs));
  pushInteraction();
}

export function hideDamageCap(source: string): void {
  const wasShown = isDamageCapShown();
  const wasInteractive = interactive;
  controller.clearOverlayAutoHideTimer();
  interactive = false;
  controller.setOverlayInteractiveMode(false);
  // Before the hide: the game only takes focus back from one of our windows.
  if (wasInteractive) returnFocusToWarframe();
  pushInteraction();
  controller.hideOverlayWindow();
  if (wasShown) log.info(`[DamageCap] hidden via ${source}`);
}

function cardPayload(mission: DamageCapMission): DamageCapCardPayload {
  return {
    node: mission.nodeLabel ?? mission.missionName ?? mission.node,
    count: mission.count,
    maxBase: mission.maxBase,
    hits: mission.hits.slice(0, CARD_HITS),
  };
}

function cardDurationMs(): number {
  const seconds = normalizeLootRotationSeconds(
    ctx.overlaySettings.damageCapSeconds,
    OVERLAY_SETTINGS_DEFAULTS.damageCapSeconds,
  );
  return seconds * 1_000;
}

function showCard(mission: DamageCapMission): void {
  if (!isDamageCapOverlayEnabled(ctx.overlaySettings)) return;
  if (!isDamageCapShown()) {
    interactive = overlaysStartInteractive(ctx.overlaySettings, process.platform);
  }
  currentHideAfterMs = cardDurationMs();
  controller.createOverlayWindow();
  controller.sendOverlayEvent(DAMAGE_CAP_DATA, cardPayload(mission));
  pushInteraction();
  // Every new hit restarts the stay, so the card goes once the hits stop.
  if (interactive || currentHideAfterMs === 0) controller.clearOverlayAutoHideTimer();
  else controller.scheduleOverlayAutoHide(currentHideAfterMs);
}

const missionParser = createEndlessRotationParser();
const damageParser = createDamageCapParser();
const owners = createAvatarOwners();
const acceptLine = createDbwinEchoGate();
/** The login line sits near the top of EE.log, well inside this. */
const LOG_HEAD_BYTES = 1024 * 1024;

/** The monitor starts at the end of the log, past the login line of a game that
 *  was already running; read the player's name from the top instead. */
function readLocalPlayerFromLogHead(): void {
  const logPath = resolveEeLogPath();
  if (!logPath) return;
  let fd: number | null = null;
  try {
    fd = fs.openSync(logPath, "r");
    const buffer = Buffer.alloc(LOG_HEAD_BYTES);
    const read = fs.readSync(fd, buffer, 0, buffer.length, 0);
    owners.setLocalPlayer(loggedInPlayer(buffer.subarray(0, read).toString("utf8")));
  } catch (err) {
    log.warn("[DamageCap] could not read the player name:", normalizeErrorMessage(err));
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

function hitOwner(source: string | null): { player: string | null; mine: boolean | null } {
  const player = owners.ownerOf(source);
  const local = owners.localPlayer();
  return { player, mine: player && local ? player === local : null };
}

function onEeLogLine(line: string, source: "dbwin" | "file"): void {
  if (!acceptLine(line, source)) return;
  owners.feedLine(line);
  for (const event of missionParser.feedLine(line)) {
    if (event.type === "mission-start") {
      damageParser.reset();
      tracker.missionStart(event.missionName, event.nodeId);
    } else if (event.type === "mission-ready") {
      tracker.missionNode(event.nodeId);
    } else if (event.type === "mission-end") {
      tracker.missionEnd();
      hideDamageCap(`mission-${event.reason}`);
    }
  }
  const hit = damageParser.feedLine(line);
  if (!hit) return;
  const owner = hitOwner(hit.source);
  if (owner.mine === false && owner.player && squadShare.sendsOwnHits(owner.player)) {
    onLinkedFriendHit(hit, owner.player);
    return;
  }
  // A client's log only has its own hits, so there an unknown owner is the player too.
  if (owner.mine ?? !squadShare.isSelfHost()) squadShare.publishHit(hit);
  // A teammate without the app: nobody but the host can tell the friends of their hits.
  else if (owner.player && hit.base !== null) squadShare.publishHit(hit, owner.player);
  const described = `${hit.base === null ? "past the cap" : hit.base.toExponential(3)} ${hit.damageType ?? "?"} from ${hit.sourceType ?? "?"} (${owner.player ?? "unknown player"})`;
  // Only a teammate's known hit is dropped: an unknown owner may be the player's.
  if (owner.mine === false && ctx.overlaySettings.damageCapOnlyMine !== false) {
    log.info(`[DamageCap] teammate hit skipped: ${described}`);
    return;
  }
  const mission = tracker.hit(hit, owner);
  log.info(`[DamageCap] capped hit #${mission.count}: ${described}`);
  showCard(mission);
}

/** A linked friend's hit in the host's own log. Their app sends the ones on living enemies;
 *  the ones on enemies already dead are here alone, so they go to the friends from here. */
function onLinkedFriendHit(hit: CappedHit, player: string): void {
  if (hit.base === null) return;
  squadShare.publishHit(hit, player);
  if (!squadShare.showsFriendHits()) return;
  const mission = tracker.hit(hit, { player, mine: false });
  log.info(`[DamageCap] ${hit.base.toExponential(3)} from ${hit.sourceType ?? "?"} (${player})`);
  showCard(mission);
}

/** Hits a friend's app sent, shown as the squad's hits in a host's own log are. */
export function addFriendHits({ from, player, mine, friend, hits }: HitReport): void {
  // Their mission can go on after this player left it.
  if (!tracker.current()) return;
  if (!mine && !friend && ctx.overlaySettings.damageCapOnlyMine !== false) return;
  let mission: DamageCapMission | null = null;
  for (const hit of hits) {
    mission = tracker.hit(
      { ...hit, uptime: null, applied: DAMAGE_CAP, source: null },
      { player, mine, from },
    );
  }
  if (!mission) return;
  log.info(`[DamageCap] ${hits.length} capped hit(s) of ${player} shared by ${from}`);
  showCard(mission);
}

export function configureOverlaySettingsPersistence(persist: () => void): void {
  persistOverlaySettings = persist;
}

export function getDamageCapPlacementRect() {
  return controller.getOverlayBoundsForActiveDisplay();
}

export function positionDamageCapWindow(): void {
  controller.positionOverlayWindow(controller.getAnchorMeta());
}

/** Theme and language pushes reach this window with the other overlays. */
export function sendToDamageCapWindow(channel: string, payload: unknown): void {
  controller.sendOverlayEvent(channel, payload);
}

export function register(): void {
  unsubscribeLines?.();
  unsubscribeLines = addLineListener(onEeLogLine);
  readLocalPlayerFromLogHead();

  onAuthorized(DAMAGE_CAP_READY, assertDamageCapSender, (event) => {
    controller.markRendererReady(event.sender.id);
  });
  onAuthorized(DAMAGE_CAP_CLOSE, assertDamageCapSender, () => {
    hideDamageCap("close-button");
  });
  handleAuthorized(DAMAGE_CAP_GET, assertMainRendererSender, () => damageCapState());
}
