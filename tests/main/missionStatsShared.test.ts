import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let tmpDir = "";

vi.mock("electron", () => ({ app: { getPath: () => tmpDir } }));
vi.mock("../../services/logger", () => ({
  withScope: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() }),
}));

import type { MissionRunStats } from "../../config/shared/missionStatsTypes";
import {
  appendSummary,
  loadHistory,
  recentSummaries,
  unloadHistory,
} from "../../services/missionRewardsHistory";
import {
  addSharedStats,
  onSummaryRecorded,
  processFileLine,
  reset,
  setFinishedListener,
} from "../../services/missionStats";

// A client's mission: its own log has the time and the relics, the host's app the rest.
const HOSTED: MissionRunStats = {
  durationSec: 124,
  kills: 310,
  curve: { fromSec: 0, toSec: 120, bucketSec: 10, kills: [20, 30] },
  waves: [],
  steps: [],
  objectives: [{ key: "rotations", count: 1 }],
  relics: [],
};

const REWARD = "/Lotus/StoreItems/Types/Recipes/Components/FormaBlueprint";

const shared = (missionType = "MT_SURVIVAL", endedAt = Date.now()) => ({
  missionType,
  endedAt,
  stats: HOSTED,
  from: "bossip",
});

/** Plays a mission of two minutes; the last line ends it now. */
function play(startSec: number, type = "MT_SURVIVAL"): void {
  const line = (t: number, text: string) => processFileLine(`${t.toFixed(3)} ${text}`, true);
  line(startSec, `Game [Info]: OnStateStarted, mission type=${type}`);
  vi.advanceTimersByTime(60_000);
  line(startSec + 60, "Sys [Info]: VoidProjections: OpenVoidProjectionRewardScreenRMI");
  line(startSec + 60, `Sys [Info]: VoidProjections: local player gets reward ${REWARD}`);
  vi.advanceTimersByTime(60_000);
  line(startSec + 120, "Sys [Info]: EOM missionLocationUnlocked=1");
}

function record(id: string, missionType = "MT_SURVIVAL"): void {
  appendSummary({
    id,
    endedAt: Date.now(),
    readAt: Date.now(),
    missionCount: 1,
    missionType,
    items: [],
    credits: 0,
    endo: 0,
  });
  onSummaryRecorded();
}

const statsOf = (id: string) => recentSummaries(10).find((entry) => entry.id === id)?.stats;
const COMPLETED = {
  ...HOSTED,
  relics: [expect.objectContaining({ item: expect.stringContaining("Forma") })],
  sharedBy: "bossip",
};

describe("a mission a friend hosted", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "mission-shared-"));
    loadHistory();
    reset();
    setFinishedListener(() => {});
  });
  afterEach(() => {
    unloadHistory();
    vi.useRealTimers();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("gets the host's figures and keeps the player's own relics", () => {
    play(100);
    record("mission");
    expect(statsOf("mission")?.kills).toBeNull();
    vi.advanceTimersByTime(4_000);
    expect(addSharedStats(shared("MT_SURVIVAL", Date.now() - 5_000))).toBe(true);
    expect(statsOf("mission")).toEqual(COMPLETED);
    // Still there, with the name, after a restart.
    unloadHistory();
    loadHistory();
    expect(statsOf("mission")).toEqual(COMPLETED);
  });

  it("takes them before the rewards are recorded, or before the player's log ends", () => {
    play(100);
    expect(addSharedStats(shared())).toBe(false);
    record("waiting");
    expect(statsOf("waiting")).toEqual(COMPLETED);
    vi.advanceTimersByTime(200_000);
    expect(addSharedStats(shared("MT_SURVIVAL", Date.now() + 120_000))).toBe(false);
    play(500);
    record("early");
    expect(statsOf("early")).toEqual(COMPLETED);
  });

  it("leaves another mission alone, the one before it included", () => {
    play(100);
    record("before");
    vi.advanceTimersByTime(60_000);
    expect(addSharedStats(shared())).toBe(false);
    play(400, "MT_DEFENSE");
    record("after", "MT_DEFENSE");
    expect(statsOf("before")?.kills).toBeNull();
    expect(statsOf("after")?.kills).toBeNull();
  });
});
