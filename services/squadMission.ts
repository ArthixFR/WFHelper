// The mission going on, with the figures a friend who hosts it shares when this player's
// own log has none.

import type { ArbiLiveStats } from "../config/shared/arbiTypes";
import { getLiveArbiStats } from "./arbiRunTracker";
import type { LiveMission } from "./killPace";
import { liveMission } from "./missionStats";
import { squadShare, type SharedMission } from "./squadShare";

export interface SquadMission extends LiveMission {
  /** The friend whose app sent the figures; null for this player's own. */
  via: string | null;
}

function sharedFor(mission: LiveMission | null): SharedMission | null {
  // Own figures always win: with them, this player is the host.
  return mission && !mission.pace ? squadShare.sharedMission(mission.missionType) : null;
}

export function squadMission(): SquadMission | null {
  const own = liveMission();
  const shared = sharedFor(own);
  if (!own) return null;
  if (!shared) return { ...own, via: null };
  return { ...own, pace: shared.pace, fighting: shared.fighting, via: shared.from };
}

export function squadArbiStats(detailed = false): ArbiLiveStats | null {
  const own = getLiveArbiStats(detailed);
  if (!own || own.hostTelemetry) return own;
  const figures = sharedFor(liveMission())?.arbitration;
  return figures ? { ...own, ...figures, hostTelemetry: true } : own;
}
