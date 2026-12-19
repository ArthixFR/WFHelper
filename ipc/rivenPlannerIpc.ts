import { assertMainRendererSender, handleAuthorized } from "./ipcSecurity";
import ctx from "./context";
import { withScope } from "../services/logger";
import * as rivenData from "../services/rivenData";
import { buildPlannerWeapon, plannerWeaponNames } from "../services/rivenPools";
import {
  deletePlannerEntry,
  getPlannerState,
  savePlannerEntry,
  setPlanFollow,
} from "../services/rivenPlanStore";
import { getNotificationSound } from "../services/notificationSound";
import { normalizeNotificationVolume } from "../config/shared/notificationSound";
import { rollProgress, type ReadTrait, type RollProgress } from "../config/shared/rivenOdds";
import { applyOverrides, sanitizePlannerEntry } from "../config/shared/rivenPlanState";
import {
  NOTIFICATION_SOUND_PLAY,
  RIVEN_PLANNER_FOLLOW,
  RIVEN_PLANNER_DELETE,
  RIVEN_PLANNER_SAVE,
  RIVEN_PLANNER_STATE,
  RIVEN_PLANNER_WEAPON,
  RIVEN_PLANNER_WEAPONS,
} from "../config/shared/ipcChannels";

const log = withScope("rivenPlanner");

const MAX_WEAPON_NAME = 120;

function weaponArg(value: unknown): string | null {
  return typeof value === "string" && value.trim() && value.length <= MAX_WEAPON_NAME
    ? value.trim()
    : null;
}

/** A card stat as the overlay grades it. */
interface PlanCardStat {
  name: string;
  positive: boolean;
  grade: string;
}

interface RivenPlanProgress extends RollProgress {
  weapon: string;
}

/** Turns an English card label into the tag the weapon's pool uses. */
function cardTag(rivenTypeKey: string, name: string): string | null {
  const tag = rivenData.statNameToTag(name);
  if (!tag) return null;
  return rivenData.findUpgradeEntry(rivenTypeKey, tag)?.tag ?? tag;
}

/** How a freshly rolled card stands against the active plan, when it is for this weapon. */
export function planProgressFor(
  weaponName: string,
  stats: readonly PlanCardStat[],
): RivenPlanProgress | null {
  const state = getPlannerState();
  const entry = state.follow && state.active ? state.entries[state.active] : null;
  if (!entry || !weaponName) return null;
  const family = rivenData.getRivenFamilySlug(weaponName);
  if (!family || family !== rivenData.getRivenFamilySlug(entry.weapon)) return null;
  const facts = rivenData.getRivenWeaponFacts(entry.weapon);
  const built = buildPlannerWeapon(entry.weapon);
  if (!facts || !built) return null;
  const positives: ReadTrait[] = [];
  let negative: ReadTrait | null = null;
  for (const stat of stats) {
    const tag = cardTag(facts.rivenTypeKey, stat.name);
    if (!tag) return null;
    if (stat.positive) positives.push({ tag, grade: stat.grade });
    else negative = { tag, grade: stat.grade };
  }
  const progress = rollProgress(applyOverrides(built, entry.overrides), entry.plan, {
    positives,
    negative,
  });
  return { weapon: entry.weapon, ...progress };
}

/** Rings the app's notification sound for a card that advances the plan. */
export function ringPlanProgress(progress: RivenPlanProgress | null): void {
  if (!progress || !(progress.target || progress.lockReady || progress.spliceReady)) return;
  if (!getPlannerState().ding) return;
  const window = ctx.mainWindow;
  if (!window || window.isDestroyed()) return;
  try {
    window.webContents.send(NOTIFICATION_SOUND_PLAY, {
      volume: normalizeNotificationVolume(ctx.overlaySettings.notificationSoundVolume),
      revision: getNotificationSound()?.revision ?? null,
    });
  } catch (err) {
    log.warn("riven plan sound failed:", String(err));
  }
}

export function register(): void {
  handleAuthorized(RIVEN_PLANNER_WEAPONS, assertMainRendererSender, () => plannerWeaponNames());

  handleAuthorized(RIVEN_PLANNER_WEAPON, assertMainRendererSender, (_event, weapon: unknown) => {
    const name = weaponArg(weapon);
    return name ? buildPlannerWeapon(name) : null;
  });

  handleAuthorized(RIVEN_PLANNER_STATE, assertMainRendererSender, () => getPlannerState());

  handleAuthorized(RIVEN_PLANNER_SAVE, assertMainRendererSender, (_event, raw: unknown) => {
    const entry = sanitizePlannerEntry(raw);
    if (!entry || !rivenData.getRivenWeaponFacts(entry.weapon)) return getPlannerState();
    return savePlannerEntry(entry);
  });

  handleAuthorized(RIVEN_PLANNER_DELETE, assertMainRendererSender, (_event, weapon: unknown) => {
    const name = weaponArg(weapon);
    return name ? deletePlannerEntry(name) : getPlannerState();
  });

  handleAuthorized(
    RIVEN_PLANNER_FOLLOW,
    assertMainRendererSender,
    (_event, follow: unknown, ding: unknown) =>
      setPlanFollow(
        typeof follow === "boolean" ? follow : undefined,
        typeof ding === "boolean" ? ding : undefined,
      ),
  );
}
