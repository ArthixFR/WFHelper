import fs from "node:fs";
import zlib from "node:zlib";
import { promisify } from "node:util";
import { withScope } from "./logger";
import { createRunTracker } from "./runTracker";
import { createArbiParser } from "./arbiRunParser";
import type { ArbiParsedRun } from "./arbiRunParser";
import type { ArbiLiveStats, ArbiRunEndReason, ArbiRunRecord } from "../config/shared/arbiTypes";
import { ARBI_SPAWN_DATA_VERSION } from "../config/shared/arbiTypes";
import { normalizeErrorMessage } from "../config/shared/errors";
import type { MissionRewardSummary } from "../config/shared/missionRewardsTypes";
import { findRunForSummary, vitusFromSummary } from "./arbiVitusLink";
import type { SharedArbiRun } from "./sharedArbiRun";

const log = withScope("arbiRunTracker");

/** Same floor the summary overlay uses - shorter runs aren't worth an entry. */
const MIN_SAVED_ROTATIONS = 2;
/** Stored logs re-read per launch for cadence intervals; the rest wait for the
 * next start rather than holding a large index's startup. */
const MAX_CADENCE_BACKFILL = 200;
/** Two logs of one run reach their end within this; the shortest saved run takes longer. */
const SAME_RUN_MS = 120_000;

/** The parser the tracker feeds, kept for its mid-run snapshot. */
let liveParser: ReturnType<typeof createArbiParser> | null = null;

/** A run this player joined: their own log has its names and times, not its figures. */
interface JoinedRun {
  run: { id: string; startedAt: number };
  parsed: ArbiParsedRun;
  endReason: ArbiRunEndReason;
  at: number;
}

let joined: JoinedRun | null = null;
let shared: { run: SharedArbiRun; from: string; at: number } | null = null;

function recordOf(
  run: { id: string; startedAt: number },
  parsed: ArbiParsedRun,
  endReason: ArbiRunEndReason,
  logSizeBytes: number,
): ArbiRunRecord {
  const endSec = parsed.runEndSec ?? parsed.lastActivitySec;
  const gameElapsedMs = Math.max(0, (endSec - parsed.runStartSec) * 1000);
  return {
    id: run.id,
    startedAt: run.startedAt,
    endedAt: run.startedAt + gameElapsedMs,
    missionName: parsed.missionName,
    node: parsed.node,
    missionType: parsed.missionType,
    missionTypeRaw: parsed.missionTypeRaw,
    solNode: parsed.solNode,
    durationSec: parsed.durationSec,
    rotations: parsed.rotations,
    drones: parsed.drones,
    totalEnemies: parsed.totalEnemies,
    vitusActual: null,
    logFile: logSizeBytes > 0 ? `${run.id}.log.gz` : null,
    logSizeBytes,
    endReason,
    source: "live",
    stats: parsed.stats,
    players: parsed.players,
  };
}

const tracker = createRunTracker<ArbiParsedRun, ArbiRunEndReason, ArbiRunRecord>({
  log,
  label: "[Arbi]",
  indexFile: "arbi-runs.json",
  logsDir: "arbi-logs",
  createParser: () => (liveParser = createArbiParser()),
  skipReason(parsed) {
    if (!parsed.hostTelemetry) return "client-side run, no AI data in the log";
    if (parsed.rotations < MIN_SAVED_ROTATIONS) return `${parsed.rotations} rotation(s)`;
    return null;
  },
  onSkipped(run, parsed, endReason) {
    if (parsed.hostTelemetry) return;
    joined = { run, parsed, endReason, at: Date.now() };
    saveSharedRun();
  },
  isRecord: () => true,
  buildRecord: recordOf,
  describe: (record) =>
    `${record.node} (${record.missionType}), ` +
    `${record.rotations} rotations, ${record.drones} drones, end=${record.endReason}` +
    (record.sharedBy ? `, shared by ${record.sharedBy}` : ""),
  sameTarget: (a, b) => a.node === b.node,
  // Full stats beat none.
  richness: (record) => (record.stats !== null ? 1 : 0),
  adoptAnnotations(winner, loser) {
    if (winner.vitusActual === null && loser.vitusActual !== null) {
      winner.vitusActual = loser.vitusActual;
      if (loser.vitusSource) winner.vitusSource = loser.vitusSource;
    }
  },
});

function isSameMission(own: ArbiParsedRun, theirs: SharedArbiRun): boolean {
  if (own.solNode && theirs.solNode) return own.solNode === theirs.solNode;
  if (own.missionTypeRaw && theirs.missionTypeRaw) {
    return own.missionTypeRaw === theirs.missionTypeRaw;
  }
  return true;
}

/** Saves the joined run once both this player's log and the host's app are through with it,
 *  whichever comes first. */
function saveSharedRun(): void {
  if (!joined || !shared) return;
  if (Math.abs(joined.at - shared.at) > SAME_RUN_MS || !isSameMission(joined.parsed, shared.run)) {
    // The older one belongs to a run the other side never told of.
    if (joined.at < shared.at) joined = null;
    else shared = null;
    return;
  }
  const { run, parsed, endReason } = joined;
  const figures = shared.run;
  const record = recordOf(
    run,
    {
      ...parsed,
      ...figures,
      missionTypeRaw: figures.missionTypeRaw ?? parsed.missionTypeRaw,
      solNode: figures.solNode ?? parsed.solNode,
    },
    endReason,
    0,
  );
  record.sharedBy = shared.from;
  joined = null;
  shared = null;
  tracker.addRecord(record);
}

/** A run a friend hosted, from their app. */
export function addSharedRun(run: SharedArbiRun, from: string): void {
  shared = { run, from, at: Date.now() };
  saveSharedRun();
}

/** For a run this player joined: some modes leave a client's log quiet for a long time. */
export const keepArbiRunAlive = tracker.keepAlive;

export const processArbiLine = tracker.processLine;

/** The run being captured so far; null between runs. */
export function getLiveArbiStats(detailed = false): ArbiLiveStats | null {
  return tracker.isCapturing() ? (liveParser?.liveSnapshot(detailed) ?? null) : null;
}
export const setArbiTrackingEnabled = tracker.setTrackingEnabled;
export const notifyEeLogReset = tracker.notifyEeLogReset;
export const shutdownArbiTracker = tracker.shutdown;
export const setArbiCallbacks = tracker.setCallbacks;
export const getRuns = tracker.getRuns;
export const awaitPendingArbiSaves = tracker.awaitPendingSaves;
export const getDiskUsageBytes = tracker.getDiskUsageBytes;
export const setRunTags = tracker.setRunTags;
export const setRunNotes = tracker.setRunNotes;
export const deleteRunLog = tracker.deleteRunLog;
export const deleteRun = tracker.deleteRun;
export const addImportedRunFromFile = tracker.addImportedRunFromFile;
export const getRunLogPath = tracker.getRunLogPath;

/** A manual entry; it replaces whatever mission tracking filled in. */
export function setRunVitus(id: string, vitus: number | null): ArbiRunRecord | null {
  return tracker.updateRun(id, (run) => {
    run.vitusActual = vitus;
    delete run.vitusSource;
  });
}

/** Fills Vitus from mission tracking into runs that have none yet; a manual entry
 * always stays. Returns the runs it changed. */
export function applyTrackedVitus(summaries: readonly MissionRewardSummary[]): ArbiRunRecord[] {
  const runs = tracker.getRuns();
  const changed: ArbiRunRecord[] = [];
  for (const summary of summaries) {
    const vitus = vitusFromSummary(summary);
    if (vitus === null) continue;
    const run = findRunForSummary(runs, summary);
    if (!run || run.vitusActual !== null) continue;
    run.vitusActual = vitus;
    run.vitusSource = "mission-rewards";
    changed.push(run);
    log.info(`[Arbi] Vitus ${vitus} from mission tracking set on ${run.id} (${run.node})`);
  }
  if (changed.length > 0) tracker.saveIndex();
  return changed;
}

const _gunzip = promisify(zlib.gunzip);
let _backfillPromise: Promise<void> = Promise.resolve();

/** A record can name a log that is no longer on disk (manual cleanup, a moved
 * userData). Those runs can never be re-read, so they must not take a slot. */
function _hasStoredLog(run: ArbiRunRecord): boolean {
  return tracker.getRunLogPath(run.id) !== null;
}

async function _reparseStoredLog(run: ArbiRunRecord): Promise<ArbiParsedRun | null> {
  const logPath = tracker.getRunLogPath(run.id);
  if (!logPath) return null;
  const content = (await _gunzip(await fs.promises.readFile(logPath))).toString("utf-8");
  const parser = createArbiParser();
  for (const line of content.split(/\r?\n/)) parser.feedLine(line);
  return parser.finalize();
}

/** Records saved before squad parsing existed re-read their stored log once.
 * Only players are taken, so newer parser heuristics cannot rewrite old stats. */
async function _backfillPlayers(): Promise<void> {
  const pending = tracker.getRuns().filter((r) => r.players === undefined);
  if (pending.length === 0) return;
  let found = 0;
  for (const run of pending) {
    // [] marks the record processed even when the log is gone or unreadable.
    run.players = [];
    try {
      const players = (await _reparseStoredLog(run))?.players ?? [];
      if (players.length > 0) {
        run.players = players;
        found++;
      }
    } catch (err) {
      log.warn(`[Arbi] Squad backfill failed for ${run.id}:`, normalizeErrorMessage(err));
    }
  }
  tracker.saveIndex();
  log.info(`[Arbi] Squad names backfilled for ${found} of ${pending.length} stored run(s)`);
}

/** Records saved before cadence and spawn tracking re-read their stored log once.
 * Only the intervals, saturation shares, spawn points and waves are copied over,
 * so no other stat can drift. Runs whose log is gone keep none of it, which is
 * what hides their timeline. */
async function _backfillCadence(): Promise<void> {
  // A persisted record can be missing either field entirely; the index load only
  // validates the id, so neither `stats` nor `logFile` is guaranteed present.
  // Spawn points from an older parser are re-read too, for their per-wave counts.
  const pending = tracker
    .getRuns()
    .filter(
      (r) =>
        !!r.stats &&
        (r.stats.pauseIntervals === undefined ||
          r.stats.rotationSaturationPct === undefined ||
          ((r.stats.spawnPoints?.length ?? 0) > 0 &&
            r.stats.spawnDataVersion !== ARBI_SPAWN_DATA_VERSION)) &&
        _hasStoredLog(r),
    );
  if (pending.length === 0) return;
  let filled = 0;
  // Newest first (the index order), so the runs a user is likely to open land
  // first; a bigger index finishes over the next few launches.
  for (const run of pending.slice(0, MAX_CADENCE_BACKFILL)) {
    const stats = run.stats;
    if (!stats) continue;
    try {
      const reparsed = (await _reparseStoredLog(run))?.stats;
      if (!reparsed?.pauseIntervals) continue;
      stats.pauseIntervals = reparsed.pauseIntervals;
      stats.idleIntervals = reparsed.idleIntervals ?? [];
      stats.rotationSaturationPct = reparsed.rotationSaturationPct ?? [];
      stats.spawnPoints = reparsed.spawnPoints ?? [];
      stats.spawnDataVersion = ARBI_SPAWN_DATA_VERSION;
      // A different wave count means the parser now reads the log differently;
      // keep the stored waves rather than silently reshaping the clear map.
      if (reparsed.waves && stats.waves && reparsed.waves.length === stats.waves.length) {
        stats.waves = reparsed.waves;
      }
      filled++;
    } catch (err) {
      log.warn(`[Arbi] Cadence backfill failed for ${run.id}:`, normalizeErrorMessage(err));
    }
  }
  if (filled > 0) tracker.saveIndex();
  log.info(
    `[Arbi] Cadence, spawn data and spawn waves backfilled for ${filled} of ${pending.length} stored run(s)`,
  );
}

export function initArbiTracker(): void {
  tracker.init();
  // One chain: each gunzip awaits, so startup keeps its event loop either way.
  // Nothing awaits this at startup, so a throw here must not escape as an
  // unhandled rejection and take the main process down.
  _backfillPromise = _backfillPlayers()
    .then(_backfillCadence)
    .catch((err) => log.warn("[Arbi] Backfill pass failed:", normalizeErrorMessage(err)));
}

/** Test hook: reset module state. */
export function __resetArbiTrackerForTest(): void {
  tracker.resetForTest();
  liveParser = null;
  joined = null;
  shared = null;
  _backfillPromise = Promise.resolve();
}

/** Test hook: the squad backfill kicked off by init. */
export function __arbiBackfillForTest(): Promise<void> {
  return _backfillPromise;
}
