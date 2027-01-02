// Sharing live mission data with friends: its settings, and the timer that sends the
// mission this player hosts.

import fs from "node:fs";
import readline from "node:readline";

import * as damageCapOverlayIpc from "./damageCapOverlayIpc";
import { assertMainRendererSender, handleAuthorized } from "./ipcSecurity";
import { addSharedPayout } from "./lootRotationOverlayIpc";
import { addSharedStats } from "./missionRewardsIpc";
import { broadcastToRenderers } from "./popoutIpc";
import * as relicPlanIpc from "./relicPlanIpc";
import { normalizeErrorMessage } from "../config/shared/errors";
import {
  SQUAD_SHARE_ADD_FRIEND,
  SQUAD_SHARE_GET,
  SQUAD_SHARE_REMOVE_FRIEND,
  SQUAD_SHARE_SET_ENABLED,
  SQUAD_SHARE_SET_FRIEND_ACTIVE,
  SQUAD_SHARE_SET_SHOW_HITS,
  SQUAD_SHARE_TEST_FRIEND,
  SQUAD_SHARE_UPDATED,
} from "../config/shared/ipcChannels";
import type { AddFriendResult, TestFriendResult } from "../config/shared/squadShareTypes";
import type { ArbiRunRecord } from "../config/shared/arbiTypes";
import type { PtRunRecord } from "../config/shared/profitTakerTypes";
import { addSharedPtRun } from "../services/profitTakerTracker";
import { toSharedPtRun } from "../services/sharedPtRun";
import { addSharedRun, getLiveArbiStats, keepArbiRunAlive } from "../services/arbiRunTracker";
import { addLineListener, addLogResetListener } from "../services/eeLogMonitor";
import { resolveEeLogPath } from "../services/eeLogPath";
import { withScope } from "../services/logger";
import { liveMission, setFinishedListener } from "../services/missionStats";
import { toSharedArbiRun } from "../services/sharedArbiRun";
import type { SharedArbitration } from "../services/squadProtocol";
import { squadShare } from "../services/squadShare";
import { isSquadLine } from "../services/squadTracker";
import { getWarframeProcessState } from "../services/warframeStatus";

const log = withScope("squadShareIpc");

/** As often as the cards that show the figures. */
const PUBLISH_MS = 2_000;
/** Codes are about a hundred characters long. */
const MAX_CODE_CHARS = 512;
/** A game that runs writes to its log within this, even idle in the orbiter. */
const FRESH_LOG_MS = 5 * 60_000;
/** The same for a game whose process was not found: only its last lines still come in. */
const CLOSING_LOG_MS = 60_000;

let publishTimer: ReturnType<typeof setInterval> | null = null;
/** Lines read live while the log so far is still being gone through. */
let heldLines: string[] | null = null;

function onEeLogLine(line: string, source: "dbwin" | "file"): void {
  if (source !== "file" || !isSquadLine(line)) return;
  if (heldLines) heldLines.push(line);
  else squadShare.onLines([line]);
}

/** Null means the process cannot be looked for, as on Linux. */
function gameRuns(logPath: string, process: boolean | null): boolean {
  if (process) return true;
  const quietMs = Date.now() - fs.statSync(logPath).mtimeMs;
  return quietMs < (process === null ? FRESH_LOG_MS : CLOSING_LOG_MS);
}

/** The monitor starts at the end of the log; the squad was formed further up. */
async function catchUp(): Promise<void> {
  const logPath = resolveEeLogPath();
  if (!logPath || heldLines) return;
  heldLines = [];
  const lines: string[] = [];
  let gameOver = false;
  try {
    const end = fs.statSync(logPath).size;
    if (end > 0) {
      const input = fs.createReadStream(logPath, { end: end - 1, highWaterMark: 1024 * 1024 });
      for await (const line of readline.createInterface({ input })) {
        if (isSquadLine(line)) lines.push(line);
      }
    }
    // The last log of a closed game still names its squad.
    gameOver = !gameRuns(logPath, getWarframeProcessState(true));
  } catch (err) {
    log.warn("[SquadShare] could not go through the log:", normalizeErrorMessage(err));
  }
  squadShare.onLines(lines, gameOver);
  squadShare.onLines(heldLines);
  heldLines = null;
}

function arbitrationFigures(): SharedArbitration | null {
  const stats = getLiveArbiStats();
  if (!stats?.hostTelemetry) return null;
  return {
    elapsedSec: stats.elapsedSec,
    drones: stats.drones,
    totalEnemies: stats.totalEnemies,
    expectedVitusMean: stats.expectedVitusMean,
    expectedVitusStd: stats.expectedVitusStd,
    avgDroneIntervalSec: stats.avgDroneIntervalSec,
    saturationPct: stats.saturationPct,
  };
}

function tick(): void {
  if (!squadShare.isInSquad()) return;
  const logPath = resolveEeLogPath();
  if (!logPath || !gameRuns(logPath, getWarframeProcessState())) {
    squadShare.onSquadOver();
    return;
  }
  if (!squadShare.hasLinkedFriend()) return;
  const mission = liveMission();
  if (mission && !mission.pace && squadShare.sharedMission(mission.missionType)?.arbitration) {
    keepArbiRunAlive();
  }
  squadShare.publishMission(
    mission?.pace
      ? {
          missionType: mission.missionType,
          fighting: mission.fighting,
          pace: mission.pace,
          arbitration: arbitrationFigures(),
        }
      : null,
  );
}

function syncTimer(): void {
  const running = squadShare.isRunning();
  if (running && !publishTimer) {
    publishTimer = setInterval(tick, PUBLISH_MS);
    publishTimer.unref?.();
    void catchUp();
  } else if (!running && publishTimer) {
    clearInterval(publishTimer);
    publishTimer = null;
  }
}

function text(value: unknown, max: number): string {
  return typeof value === "string" && value.length <= max ? value : "";
}

/** A saved arbitration: goes to the friends in the squad when this player hosted it. */
export function shareArbiRun(run: ArbiRunRecord): void {
  if (run.source !== "live" || run.sharedBy) return;
  const shared = toSharedArbiRun(run);
  if (shared) squadShare.publishArbitrationRun(shared);
  else log.warn(`[SquadShare] run ${run.id} has figures no other app would take`);
}

/** The same for a saved Profit-Taker run. */
export function sharePtRun(run: PtRunRecord): void {
  if (run.source !== "live" || run.sharedBy) return;
  const shared = toSharedPtRun(run);
  if (shared) squadShare.publishProfitTakerRun(shared);
  else log.warn(`[SquadShare] run ${run.id} has figures no other app would take`);
}

export function register(): void {
  addLineListener(onEeLogLine);
  addLogResetListener(() => squadShare.onSquadOver());
  squadShare.init({
    onChange: (state) => broadcastToRenderers(SQUAD_SHARE_UPDATED, state),
    onHits: damageCapOverlayIpc.addFriendHits,
    onResult: addSharedStats,
    onPayout: addSharedPayout,
    onArbitrationRun: addSharedRun,
    onProfitTakerRun: addSharedPtRun,
    onRelicPlans: relicPlanIpc.onFriendPlans,
  });
  setFinishedListener(({ missionType, endedAt, stats }) => {
    // Only the host's log has the kills, and a friend's are not this player's to pass on.
    if (stats.kills === null || stats.sharedBy) return;
    squadShare.publishResult({ missionType, endedAt, stats });
  });
  syncTimer();

  handleAuthorized(SQUAD_SHARE_GET, assertMainRendererSender, () => squadShare.state());
  handleAuthorized(SQUAD_SHARE_SET_ENABLED, assertMainRendererSender, (_event, on: unknown) => {
    squadShare.setEnabled(on === true);
    syncTimer();
    return squadShare.state();
  });
  handleAuthorized(SQUAD_SHARE_SET_SHOW_HITS, assertMainRendererSender, (_event, on: unknown) =>
    squadShare.setShowFriendHits(on === true),
  );
  handleAuthorized(
    SQUAD_SHARE_ADD_FRIEND,
    assertMainRendererSender,
    (_event, code: unknown): AddFriendResult => squadShare.addFriend(text(code, MAX_CODE_CHARS)),
  );
  handleAuthorized(SQUAD_SHARE_REMOVE_FRIEND, assertMainRendererSender, (_event, key: unknown) =>
    squadShare.removeFriend(text(key, MAX_CODE_CHARS)),
  );
  handleAuthorized(
    SQUAD_SHARE_SET_FRIEND_ACTIVE,
    assertMainRendererSender,
    (_event, key: unknown, on: unknown) =>
      squadShare.setFriendActive(text(key, MAX_CODE_CHARS), on === true),
  );
  handleAuthorized(
    SQUAD_SHARE_TEST_FRIEND,
    assertMainRendererSender,
    (_event, key: unknown): Promise<TestFriendResult> =>
      squadShare.testFriend(text(key, MAX_CODE_CHARS)),
  );
}

export function shutdown(): void {
  if (publishTimer) clearInterval(publishTimer);
  publishTimer = null;
  squadShare.shutdown();
}
