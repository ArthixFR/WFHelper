import ctx from "./context";
import { addInventoryListener } from "./inventoryIpc";
import { assertMainRendererSender, handleAuthorized } from "./ipcSecurity";
import { broadcastToRenderers } from "./popoutIpc";
import {
  MISSION_REWARDS_GET,
  MISSION_REWARDS_PAGE,
  MISSION_REWARDS_UPDATED,
} from "../config/shared/ipcChannels";
import type {
  MissionRewardSummary,
  MissionRewardSummaryView,
  MissionRewardsPage,
  MissionRewardsPayload,
} from "../config/shared/missionRewardsTypes";
import { addLineListener, addLogResetListener, isMissionEndLine } from "../services/eeLogMonitor";
import { readGameInventory } from "../services/gameMemoryInventory";
import * as missionRewards from "../services/missionRewards";
import * as missionStats from "../services/missionStats";
import { normalizeMissionRewardsQuery, queryHistory } from "../services/missionRewardsHistory";
import { onNodeLabelLearned } from "../services/learnedNodeLabels";
import { loadRegionTranslation, nodeLabel } from "../services/regionNames";

let unsubscribeLines: (() => void) | null = null;
let unsubscribeLogReset: (() => void) | null = null;
let unsubscribeInventory: (() => void) | null = null;
let unsubscribeNodeLabels: (() => void) | null = null;
let summaryListener: ((summary: MissionRewardSummary) => void) | null = null;

/** Called with each mission's rewards as they are recorded. */
export function setSummaryListener(
  listener: ((summary: MissionRewardSummary) => void) | null,
): void {
  summaryListener = listener;
}

function withNodeLabels(summaries: MissionRewardSummary[]): MissionRewardSummaryView[] {
  const named = summaries.some((summary) => summary.node || summary.runs?.some((run) => run.node));
  if (!named) return summaries;
  const translation = loadRegionTranslation();
  const label = (node: string | undefined) =>
    node ? { nodeLabel: nodeLabel(translation, node) } : {};
  return summaries.map(({ runs, ...summary }) => ({
    ...summary,
    ...label(summary.node),
    ...(runs ? { runs: runs.map((run) => ({ ...run, ...label(run.node) })) } : {}),
  }));
}

function buildPayload(): MissionRewardsPayload {
  return {
    summaries: withNodeLabels(missionRewards.getHistory()),
    status: missionRewards.getStatus(),
  };
}

function buildPage(raw: unknown): MissionRewardsPage | null {
  const query = normalizeMissionRewardsQuery(raw);
  if (!query) return null;
  const page = queryHistory(query);
  const labelled = withNodeLabels(page.latest ? [page.latest, ...page.summaries] : page.summaries);
  return {
    ...page,
    latest: page.latest ? (labelled.shift() ?? null) : null,
    summaries: labelled,
    status: missionRewards.getStatus(),
  };
}

// DBWIN delivers a line at once and the file again 13-26 s later; a line a competing
// DBWIN reader took from us is first seen in the file. Keep this above the flush lag.
const ECHO_WINDOW_MS = 30_000;
const UPTIME_STAMP = /^\s*(\d+\.\d+)\s+/;

interface Sighting {
  source: "dbwin" | "file";
  stamp: string | null;
  at: number;
  paired: boolean;
}

const sightings = new Map<string, Sighting[]>();

// Whether DBWIN text carries the uptime stamp is unverified, so a file copy pairs with
// the oldest unpaired DBWIN copy of the same text; an equal stamp marks a repeated copy.
function isEcho(line: string, source: "dbwin" | "file", now: number): boolean {
  for (const [text, seen] of sightings) {
    const recent = seen.filter((sighting) => now - sighting.at < ECHO_WINDOW_MS);
    if (recent.length > 0) sightings.set(text, recent);
    else sightings.delete(text);
  }
  const stamp = UPTIME_STAMP.exec(line)?.[1] ?? null;
  const text = line.replace(UPTIME_STAMP, "").trim();
  const seen = sightings.get(text) ?? [];
  const original =
    (stamp !== null ? seen.find((sighting) => sighting.stamp === stamp) : undefined) ??
    (source === "file"
      ? seen.find((sighting) => sighting.source === "dbwin" && !sighting.paired)
      : undefined);
  if (original) original.paired = true;
  seen.push({ source, stamp, at: now, paired: original !== undefined });
  sightings.set(text, seen);
  return original !== undefined;
}

function pushPayload(): void {
  broadcastToRenderers(MISSION_REWARDS_UPDATED, buildPayload());
}

function onEeLogLine(line: string, source: "dbwin" | "file"): void {
  if (source === "file" && missionStats.processFileLine(line, missionRewards.isTracking())) {
    pushPayload();
  }
  const end = isMissionEndLine(line);
  if ((end || missionRewards.isMissionInfoLine(line)) && isEcho(line, source, Date.now())) return;
  if (end) missionRewards.onMissionEnd(line, source);
  else missionRewards.observeLine(line, source);
}

/** The stats of a mission a friend hosted, from their app. */
export function addSharedStats(shared: missionStats.SharedMissionStats): void {
  if (missionStats.addSharedStats(shared)) pushPayload();
}

export function register(): void {
  missionStats.reset();
  missionRewards.init({
    currentInventory: () => ctx.currentInventoryData,
    readGameInventory: () => readGameInventory(),
    onChange: pushPayload,
    onSummary: (summary) => {
      missionStats.onSummaryRecorded();
      summaryListener?.(summary);
    },
  });
  missionRewards.setTrackingEnabled(ctx.overlaySettings.missionTrackingEnabled === true);
  unsubscribeLines?.();
  unsubscribeLines = addLineListener(onEeLogLine);
  unsubscribeLogReset?.();
  unsubscribeLogReset = addLogResetListener(missionStats.onLogReset);
  unsubscribeNodeLabels?.();
  unsubscribeNodeLabels = onNodeLabelLearned(pushPayload);
  unsubscribeInventory?.();
  unsubscribeInventory = addInventoryListener((data) => missionRewards.onInventoryLoaded(data));

  handleAuthorized(MISSION_REWARDS_GET, assertMainRendererSender, () => buildPayload());
  handleAuthorized(MISSION_REWARDS_PAGE, assertMainRendererSender, (_event, raw: unknown) =>
    buildPage(raw),
  );
}

export function stop(): void {
  unsubscribeLines?.();
  unsubscribeLines = null;
  unsubscribeLogReset?.();
  unsubscribeLogReset = null;
  unsubscribeNodeLabels?.();
  unsubscribeNodeLabels = null;
  sightings.clear();
  unsubscribeInventory?.();
  unsubscribeInventory = null;
  missionStats.reset();
  missionRewards.stop();
}
