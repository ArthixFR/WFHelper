import { withScope } from "./logger";
import { createRunTracker } from "./runTracker";
import { createProfitTakerParser } from "./profitTakerParser";
import type { PtParsedRun } from "./profitTakerParser";
import type { SharedPtRun } from "./sharedPtRun";
import type { PtRunEndReason, PtRunRecord } from "../config/shared/profitTakerTypes";

/** A client is back in town, and its capture over, soon after the orb died. */
const JUST_OVER_MS = 120_000;

/** The parser the tracker feeds, asked whether the player is in the fight. */
let liveParser: ReturnType<typeof createProfitTakerParser> | null = null;
/** When this player's log ended a run of theirs that it could not tell the phases of. */
let joinedRunOverAt = Number.NEGATIVE_INFINITY;

const log = withScope("profitTakerTracker");

const tracker = createRunTracker<PtParsedRun, PtRunEndReason, PtRunRecord>({
  log,
  label: "[PT]",
  indexFile: "pt-runs.json",
  logsDir: "pt-logs",
  createParser: () => (liveParser = createProfitTakerParser()),
  skipReason(parsed) {
    if (!parsed.confirmed) return "bounty was never entered";
    if (!parsed.hostTelemetry) return "client-side run, no Camper telemetry in the log";
    if (parsed.phases.length === 0) return "no phase data";
    return null;
  },
  onSkipped(_run, parsed) {
    if (parsed.confirmed && !parsed.hostTelemetry) joinedRunOverAt = Date.now();
  },
  isRecord: (raw) => Array.isArray((raw as { phases?: unknown }).phases),
  buildRecord(run, parsed, endReason, logSizeBytes) {
    const endSec = parsed.runEndSec ?? parsed.lastActivitySec;
    const gameElapsedMs = Math.max(0, (endSec - parsed.runStartSec) * 1000);
    return {
      id: run.id,
      startedAt: run.startedAt,
      endedAt: run.startedAt + gameElapsedMs,
      durationSec: parsed.durationSec,
      flightSec: parsed.flightSec,
      shieldSec: parsed.shieldSec,
      legSec: parsed.legSec,
      bodySec: parsed.bodySec,
      pylonSec: parsed.pylonSec,
      phases: parsed.phases,
      players: parsed.players,
      complete: parsed.complete,
      bugged: parsed.bugged,
      aborted: parsed.aborted,
      ...(parsed.hostMigration ? { hostMigration: true as const } : {}),
      ...(parsed.flightUnreliable ? { flightUnreliable: true as const } : {}),
      logFile: logSizeBytes > 0 ? `${run.id}.log.gz` : null,
      logSizeBytes,
      endReason,
      source: "live",
    };
  },
  describe: (record) =>
    `${record.durationSec.toFixed(3)}s, ${record.phases.length} phase(s), ` +
    `complete=${record.complete}, bugged=${record.bugged}, end=${record.endReason}` +
    (record.sharedBy ? `, shared by ${record.sharedBy}` : ""),
  // There is one orb, so start time and duration alone identify a run.
  sameTarget: () => true,
  richness: () => 0,
});

/** A run a friend hosted, from their app, as it ends. In the open world a squad can be in
 *  two places, so it only counts with a sign that this player was in the fight: their own
 *  log, or their name (`listed`) in the host's. */
export function addSharedPtRun(run: SharedPtRun, from: string, listed: boolean): void {
  const entered =
    (tracker.isCapturing() && liveParser?.isRunConfirmed()) ||
    Date.now() - joinedRunOverAt <= JUST_OVER_MS;
  if (!entered && !listed) {
    log.info(`[PT] run shared by ${from} left out: this player was not in it`);
    return;
  }
  joinedRunOverAt = Number.NEGATIVE_INFINITY;
  const endedAt = Date.now();
  const startedAt = endedAt - run.durationSec * 1_000;
  tracker.addRecord({
    ...run,
    id: tracker.runIdAt(startedAt),
    startedAt,
    endedAt,
    logFile: null,
    logSizeBytes: 0,
    source: "live",
    sharedBy: from,
  });
}

export const processProfitTakerLine = tracker.processLine;
export const setPtTrackingEnabled = tracker.setTrackingEnabled;
export const notifyPtEeLogReset = tracker.notifyEeLogReset;
export const shutdownPtTracker = tracker.shutdown;
export const setPtCallbacks = tracker.setCallbacks;
export const initPtTracker = tracker.init;
export const getPtRuns = tracker.getRuns;
export const awaitPendingPtSaves = tracker.awaitPendingSaves;
export const getPtDiskUsageBytes = tracker.getDiskUsageBytes;
export const setPtRunTags = tracker.setRunTags;
export const setPtRunNotes = tracker.setRunNotes;
export const deletePtRunLog = tracker.deleteRunLog;
export const deletePtRun = tracker.deleteRun;
export const addImportedPtRunFromFile = tracker.addImportedRunFromFile;
export const getPtRunLogPath = tracker.getRunLogPath;
export function __resetPtTrackerForTest(): void {
  tracker.resetForTest();
  liveParser = null;
  joinedRunOverAt = Number.NEGATIVE_INFINITY;
}
