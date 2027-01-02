import { WFM_AWAY_IDLE_MINUTES_DEFAULT } from "../shared/wfm";

import type { RewardOverlayLayout } from "../shared/rewardOverlayLayout";
import { DEFAULT_REWARD_BEST_PICK, type RewardBestPickRule } from "../shared/rewardBestPick";
import type { OverlayLayout, OverlayLayoutKind } from "../shared/overlayLayout";
import type { UpdateChannel } from "../shared/updateChannel";

interface CycleAlerts {
  earth: boolean;
  cetus: boolean;
  vallis: boolean;
  cambion: boolean;
  duviri: boolean;
}

export interface FissureAlert {
  id: string;
  tier: string;
  missionType: string;
  steelPath: "any" | "normal" | "steel";
  planet: string;
}

export const OVERLAY_WINDOW_KEYS = [
  "reward",
  "planner",
  "rivenLeft",
  "rivenRight",
  "arbiSummary",
  "tradeNotification",
  "lootRotation",
  "damageCap",
  "killPace",
] as const;
export type OverlayWindowKey = (typeof OVERLAY_WINDOW_KEYS)[number];

/** How much a shared stat's match credit hangs on the two rolls being close. */
export const RIVEN_SIMILAR_ROLL_WEIGHTS = ["presence", "moderate", "strong"] as const;
export type RivenSimilarRollWeight = (typeof RIVEN_SIMILAR_ROLL_WEIGHTS)[number];
/** Lowest match a partial listing needs to show under "Similar on WFM". */
export const RIVEN_SIMILAR_MIN_MATCH_OPTIONS = [30, 50, 70] as const;
type RivenSimilarMinMatch = (typeof RIVEN_SIMILAR_MIN_MATCH_OPTIONS)[number];

/** The trade toast has a fixed size: it keeps a saved position but never a scale. */
export function isScalableOverlayWindow(key: OverlayWindowKey): boolean {
  return key !== "tradeNotification";
}

export interface OverlaySavedWindowBounds {
  x: number;
  y: number;
  displayId?: string | null;
  // Content pixels, before the display and user zoom are applied.
  width?: number;
  height?: number;
}

/** Notifications for the valence bonuses Ergo Glast and Eleanor sell. */
export interface AdversaryAlerts {
  enabled: boolean;
  tenet: boolean;
  coda: boolean;
  /** Also a bonus no higher than the owned one, when fusing it raises that one. */
  fusion: boolean;
  /** Also weapons the player does not own. */
  unowned: boolean;
}

export interface OverlaySettings {
  overlayLayouts?: Partial<Record<OverlayLayoutKind, OverlayLayout>>;
  rewardLayout?: RewardOverlayLayout;
  [key: string]: unknown;
  autoTriggerEnabled: boolean;
  hotkeyEnabled: boolean;
  hotkey: string;
  interactionHotkeyEnabled: boolean;
  interactionHotkey: string;
  rivenRescanHotkeyEnabled: boolean;
  rivenRescanHotkey: string;
  /** Shows the whole app as an in-game overlay; the next press hides it. */
  appOverlayHotkeyEnabled: boolean;
  appOverlayHotkey: string;
  worldNotificationsEnabled: boolean;
  cycleAlerts: CycleAlerts;
  cycleAlertMinutesBefore: number;
  fissureAlerts: FissureAlert[];
  adversaryAlerts: AdversaryAlerts;
  notificationSoundEnabled: boolean;
  notificationSoundVolume: number;
  /** Play the Windows notification sound instead of the app's own clip. The
   *  system sound obeys the System Sounds volume; the clip obeys WFHelper's. */
  notificationSoundUsesSystem: boolean;
  wfmNotificationsEnabled: boolean;
  messageNotificationsEnabled: boolean;
  messageNotificationsWhileFocused: boolean;
  autoCloseWfmOrders: boolean;
  /** Flip WFM presence to "In Game" while Warframe runs, restore it on exit. */
  wfmAutoIngameEnabled: boolean;
  /** Minutes an online/ingame presence is held before dropping to invisible; 0 = no expiry. */
  wfmStatusHoldMinutes: number;
  /** Go invisible after `wfmAwayIdleMinutes` without keyboard or mouse input. */
  wfmAwayIdleEnabled: boolean;
  wfmAwayIdleMinutes: number;
  /** Hold invisible whenever Warframe is not running. */
  wfmAwayWhenClosedEnabled: boolean;
  tradeRepHotkeyEnabled: boolean;
  tradeRepHotkey: string;
  /** Seconds the trade toast holds. A +rep offer overrides anything shorter,
   *  so the user can still reach the keybind. */
  tradeNotificationSeconds: number;
  /** Also raise an OS notification on a trade; the in-game toast shows either way. */
  tradeDesktopNotificationsEnabled: boolean;
  /** Seconds a Windows notification stays on screen. Windows only: the toast is
   *  raised as incomingCall so it holds until we pull it back. */
  windowsNotificationSeconds: number;
  /** Seconds the relic reward card stays up, counted from the reward screen opening.
   *  0 keeps it until the game closes the reward screen. */
  rewardOverlaySeconds: number;
  /** The criteria, in order, the reward card uses to crown its best reward. */
  rewardBestPick: RewardBestPickRule[];
  relicRewardsOverlayEnabled: boolean;
  relicRecommendationOverlayEnabled: boolean;
  tradeNotificationOverlayEnabled: boolean;
  rivenOverlayEnabled: boolean;
  arbiSummaryOverlayEnabled: boolean;
  /** Arbitration stats updated during the run, in the summary overlay's window. */
  arbiLiveOverlayEnabled: boolean;
  /** Endless missions: the next rotation's loot table, shown at each payout. */
  lootRotationOverlayEnabled: boolean;
  /** Seconds the mission-start loot card stays up; 0 keeps it until the next card. */
  lootRotationStartSeconds: number;
  /** Seconds the card stays up after a rotation; 0 keeps it until the next card. */
  lootRotationRotationSeconds: number;
  /** Missions for Simaris' synthesis target, shown when the player accepts it. */
  synthesisOverlayEnabled: boolean;
  /** Seconds the synthesis card stays up; 0 keeps it until the next card. */
  synthesisSeconds: number;
  /** Hits past the damage cap, on a card that comes up at each capped hit. */
  damageCapOverlayEnabled: boolean;
  /** Seconds the card stays up after the last capped hit; 0 keeps it until the mission ends. */
  damageCapSeconds: number;
  /** Keep only the local player's hits; off shows the squad's with their names (host only). */
  damageCapOnlyMine: boolean;
  /** Live kills per minute of the squad, in the modes where killing is the point. */
  killPaceOverlayEnabled: boolean;
  /** Shows that card in every mode, as long as there is a pace to show. */
  killPaceAlwaysShown: boolean;
  /** Shows or hides that card for the current mission, whatever its mode. */
  killPaceHotkeyEnabled: boolean;
  killPaceHotkey: string;
  arbiTrackingEnabled: boolean;
  /** Read the game's resident inventory after each mission; a missing key is off. */
  missionTrackingEnabled: boolean;
  /** Refresh inventory in the background; only applies to the helper source. */
  autoInventorySyncEnabled: boolean;
  /** Save failed-scan OCR images (riven crops, reward scan-debug bundles); on unless opted out. */
  ocrDebugImagesEnabled: boolean;
  /** Refuse the legacy Windows injection vectors audio and overlay suites use.
   *  Takes effect on the next start; also blocks legacy IMEs. */
  blockThirdPartyInjection: boolean;
  /** Closing the window hides it to the system tray instead of quitting, so
   *  alerts, notifications and EE.log watching keep running. */
  keepRunningOnClose: boolean;
  warframeLifecycleEnabled: boolean;
  /** Which GitHub releases the app offers as updates; a beta build defaults to "beta". */
  updateChannel: UpdateChannel;
  /** Warframe's in-game interface scale, used to align reward OCR crops. */
  warframeUiScale: number;
  /** Prefer the EE.cfg-detected scale; off makes the manual slider authoritative. */
  warframeUiScaleAuto: boolean;
  /** Main-window zoom multiplier applied on top of the display-derived base. */
  uiScale: number;
  overlayScale: number;
  /** Per-window scale override; windows without an entry use overlayScale. */
  overlayWindowScales: Partial<Record<OverlayWindowKey, number>>;
  overlayWindowBounds: Partial<Record<OverlayWindowKey, OverlaySavedWindowBounds>>;
  /** True once the user has dragged a live overlay; retires the move hint chip. */
  overlayDragHintDismissed: boolean;
  /** Linux only: reward, planner and riven overlays open taking clicks, since native
   *  Wayland never delivers the interaction hotkey. */
  linuxOverlaysInteractive: boolean;
  /** "Similar on WFM" in the riven overlay and riven modal lists bidding auctions too. */
  rivenSimilarAuctionsShown: boolean;
  /** The riven overlay prints each stat's weakest and strongest roll under its bar. */
  rivenRollRangesShown: boolean;
  /** Riven modal: lowest match % a partial "Similar on WFM" listing needs. */
  rivenSimilarMinMatch: RivenSimilarMinMatch;
  /** Riven modal: how much the match % weighs roll values against shared stats. */
  rivenSimilarRollWeight: RivenSimilarRollWeight;
}

// The injection guard reads this file straight off disk before the settings
// controller exists, so the name has two readers and must only be typed once.
export const OVERLAY_SETTINGS_FILE_NAME = "overlay-settings.json";

// The reward crop ratios were measured at 99% in-game interface scale, so this
// default keeps the scale correction an exact no-op for untouched settings.
export const REFERENCE_WARFRAME_UI_SCALE = 0.99;

export const OVERLAY_SETTINGS_DEFAULTS = Object.freeze({
  rewardLayout: Object.freeze({ version: 1 as const, fields: Object.freeze({}) }),
  overlayLayouts: Object.freeze({}),
  autoTriggerEnabled: true,
  hotkeyEnabled: true,
  hotkey: "F8",
  interactionHotkeyEnabled: true,
  interactionHotkey: "F7",
  rivenRescanHotkeyEnabled: true,
  rivenRescanHotkey: "F6",
  // Off by default: a second copy of the app has to load the first time it opens.
  appOverlayHotkeyEnabled: false,
  appOverlayHotkey: "F10",
  worldNotificationsEnabled: true,
  cycleAlerts: Object.freeze({
    earth: false,
    cetus: false,
    vallis: false,
    cambion: false,
    duviri: false,
  }),
  cycleAlertMinutesBefore: 3,
  fissureAlerts: Object.freeze([] as FissureAlert[]),
  adversaryAlerts: Object.freeze({
    enabled: false,
    tenet: true,
    coda: true,
    fusion: false,
    unowned: true,
  }),
  notificationSoundEnabled: true,
  notificationSoundVolume: 1,
  notificationSoundUsesSystem: false,
  wfmNotificationsEnabled: false,
  messageNotificationsEnabled: true,
  // Off by default: while focused you also see your own sends, so stay quiet.
  messageNotificationsWhileFocused: false,
  autoCloseWfmOrders: true,
  // Off by default: it changes how other traders see you.
  wfmAutoIngameEnabled: false,
  wfmStatusHoldMinutes: 0,
  wfmAwayIdleEnabled: false,
  wfmAwayIdleMinutes: WFM_AWAY_IDLE_MINUTES_DEFAULT,
  wfmAwayWhenClosedEnabled: false,
  tradeRepHotkeyEnabled: true,
  tradeRepHotkey: "F9",
  tradeNotificationSeconds: 5,
  // Off by default: the in-game toast already covers the common case.
  tradeDesktopNotificationsEnabled: false,
  windowsNotificationSeconds: 5,
  rewardOverlaySeconds: 0,
  rewardBestPick: DEFAULT_REWARD_BEST_PICK as RewardBestPickRule[],
  relicRewardsOverlayEnabled: true,
  relicRecommendationOverlayEnabled: true,
  tradeNotificationOverlayEnabled: true,
  rivenOverlayEnabled: true,
  arbiSummaryOverlayEnabled: true,
  // Off by default: it stays on screen for the whole run.
  arbiLiveOverlayEnabled: false,
  lootRotationOverlayEnabled: true,
  lootRotationStartSeconds: 30,
  lootRotationRotationSeconds: 45,
  synthesisOverlayEnabled: true,
  synthesisSeconds: 20,
  // Off by default: the game logs only part of the capped hits.
  damageCapOverlayEnabled: false,
  damageCapSeconds: 20,
  damageCapOnlyMine: true,
  // Off by default: it stays on screen for the whole mission.
  killPaceOverlayEnabled: false,
  killPaceAlwaysShown: false,
  killPaceHotkeyEnabled: true,
  killPaceHotkey: "F11",
  arbiTrackingEnabled: true,
  missionTrackingEnabled: false,
  autoInventorySyncEnabled: true,
  ocrDebugImagesEnabled: true,
  blockThirdPartyInjection: true,
  // Off by default: closing the window has always quit, and an app that stays
  // alive in the tray unannounced reads as one that failed to exit.
  keepRunningOnClose: false,
  warframeLifecycleEnabled: false,
  updateChannel: "stable",
  warframeUiScale: REFERENCE_WARFRAME_UI_SCALE,
  warframeUiScaleAuto: true,
  uiScale: 1,
  overlayScale: 1,
  overlayWindowScales: Object.freeze({}),
  overlayWindowBounds: Object.freeze({}),
  overlayDragHintDismissed: false,
  linuxOverlaysInteractive: false,
  rivenSimilarAuctionsShown: true,
  rivenRollRangesShown: true,
  rivenSimilarMinMatch: 50,
  rivenSimilarRollWeight: "moderate",
});

/** Shortest and longest cap on the reward card; below the floor nobody can read it. */
const REWARD_OVERLAY_SECONDS_MIN = 5;
const REWARD_OVERLAY_SECONDS_MAX = 60;

/** 0 (until the screen closes) or a whole number of seconds within the bounds. */
export function normalizeRewardOverlaySeconds(value: unknown): number {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return Math.round(
    Math.min(REWARD_OVERLAY_SECONDS_MAX, Math.max(REWARD_OVERLAY_SECONDS_MIN, seconds)),
  );
}

const LOOT_ROTATION_SECONDS_MIN = 5;
// A survival rotation lasts five minutes, so a card can stay up until the next one.
export const LOOT_ROTATION_SECONDS_MAX = 300;

/** 0 (until the next card or the mission end) or whole seconds within the bounds;
 *  anything unreadable falls back to the given default. */
export function normalizeLootRotationSeconds(value: unknown, fallback: number): number {
  if (value === undefined || value === null || value === "") return fallback;
  const seconds = Number(value);
  if (!Number.isFinite(seconds)) return fallback;
  if (seconds <= 0) return 0;
  return Math.round(
    Math.min(LOOT_ROTATION_SECONDS_MAX, Math.max(LOOT_ROTATION_SECONDS_MIN, seconds)),
  );
}

// Migrate the old default because its global grab steals the standard tab shortcut.
export const LEGACY_INTERACTION_HOTKEY = "Control+Tab";

type OverlayToggleKey =
  | "relicRewardsOverlayEnabled"
  | "relicRecommendationOverlayEnabled"
  | "tradeNotificationOverlayEnabled"
  | "rivenOverlayEnabled"
  | "arbiSummaryOverlayEnabled"
  | "lootRotationOverlayEnabled"
  | "synthesisOverlayEnabled";

type OverlayToggleSettings = Partial<Pick<OverlaySettings, OverlayToggleKey>> | null | undefined;

/** Unset -> on; only an explicit `false` disables the overlay. */
function isOverlayToggleEnabled(settings: OverlayToggleSettings, key: OverlayToggleKey): boolean {
  return settings?.[key] !== false;
}

export const isRelicRewardsOverlayEnabled = (s: OverlayToggleSettings) =>
  isOverlayToggleEnabled(s, "relicRewardsOverlayEnabled");
export const isRelicRecommendationOverlayEnabled = (s: OverlayToggleSettings) =>
  isOverlayToggleEnabled(s, "relicRecommendationOverlayEnabled");
export const isTradeNotificationOverlayEnabled = (s: OverlayToggleSettings) =>
  isOverlayToggleEnabled(s, "tradeNotificationOverlayEnabled");
export const isRivenOverlayEnabled = (s: OverlayToggleSettings) =>
  isOverlayToggleEnabled(s, "rivenOverlayEnabled");
export const isArbiSummaryOverlayEnabled = (s: OverlayToggleSettings) =>
  isOverlayToggleEnabled(s, "arbiSummaryOverlayEnabled");
export const isLootRotationOverlayEnabled = (s: OverlayToggleSettings) =>
  isOverlayToggleEnabled(s, "lootRotationOverlayEnabled");
export const isSynthesisOverlayEnabled = (s: OverlayToggleSettings) =>
  isOverlayToggleEnabled(s, "synthesisOverlayEnabled");
/** Off unless turned on, unlike the toggles above. */
export const isDamageCapOverlayEnabled = (
  s: Partial<Pick<OverlaySettings, "damageCapOverlayEnabled">> | null | undefined,
) => s?.damageCapOverlayEnabled === true;
/** Off unless turned on, unlike the toggles above. */
export const isKillPaceOverlayEnabled = (
  s: Partial<Pick<OverlaySettings, "killPaceOverlayEnabled">> | null | undefined,
) => s?.killPaceOverlayEnabled === true;
/** Off unless turned on, unlike the toggles above. */
export const isArbiLiveOverlayEnabled = (
  s: Partial<Pick<OverlaySettings, "arbiLiveOverlayEnabled">> | null | undefined,
) => s?.arbiLiveOverlayEnabled === true;

/** The mode a reward, planner or riven overlay opens in, and returns to once closed. */
export function overlaysStartInteractive(
  settings: Partial<Pick<OverlaySettings, "linuxOverlaysInteractive">> | null | undefined,
  platform: string,
): boolean {
  return platform === "linux" && settings?.linuxOverlaysInteractive === true;
}
