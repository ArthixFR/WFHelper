import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ArbiLiveStats } from "../../config/shared/arbiTypes";
import type { LiveMission } from "../../services/killPace";
import type { SharedMission } from "../../services/squadShare";

const state = vi.hoisted(() => ({
  own: null as LiveMission | null,
  arbi: null as ArbiLiveStats | null,
  shared: null as SharedMission | null,
}));

vi.mock("../../services/missionStats", () => ({ liveMission: () => state.own }));
vi.mock("../../services/arbiRunTracker", () => ({ getLiveArbiStats: () => state.arbi }));
vi.mock("../../services/squadShare", () => ({
  squadShare: {
    sharedMission: (type: string) => (state.shared?.missionType === type ? state.shared : null),
  },
}));

import { squadArbiStats, squadMission } from "../../services/squadMission";

const PACE = { kills: 300, recentKpm: 240, averageKpm: 180 };
const FIGURES = {
  elapsedSec: 610,
  drones: 14,
  totalEnemies: 412,
  expectedVitusMean: 6.1,
  expectedVitusStd: 1.2,
  avgDroneIntervalSec: 41.5,
  saturationPct: 63,
};
const client: LiveMission = { id: 4, missionType: "MT_DEFENSE", pace: null, fighting: true };
const clientRun: ArbiLiveStats = {
  node: "Casta (Ceres)",
  solNode: "SolNode149",
  missionType: "defense",
  missionTypeRaw: "MT_DEFENSE",
  elapsedSec: 600,
  rotations: 3,
  drones: 0,
  totalEnemies: 0,
  expectedVitusMean: null,
  expectedVitusStd: null,
  avgDroneIntervalSec: null,
  saturationPct: null,
  players: ["Host", "Guest"],
  hostTelemetry: false,
};

describe("the mission with a friend's figures", () => {
  beforeEach(() => {
    state.own = client;
    state.arbi = clientRun;
    state.shared = {
      type: "mission",
      from: "Host",
      missionType: "MT_DEFENSE",
      fighting: true,
      pace: PACE,
      arbitration: FIGURES,
    };
  });

  it("fills in what a client's log lacks and says whose figures they are", () => {
    expect(squadMission()).toEqual({ ...client, pace: PACE, via: "Host" });
    expect(squadArbiStats()).toEqual({ ...clientRun, ...FIGURES, hostTelemetry: true });
  });

  it("keeps the player's own figures over a friend's", () => {
    const own = { ...client, pace: { ...PACE, kills: 7 } };
    const run = { ...clientRun, drones: 2, hostTelemetry: true };
    state.own = own;
    state.arbi = run;
    expect(squadMission()).toEqual({ ...own, via: null });
    expect(squadArbiStats()).toBe(run);
  });

  it("shows nothing of a friend's mission outside of the player's own", () => {
    state.own = null;
    state.arbi = null;
    expect(squadMission()).toBeNull();
    expect(squadArbiStats()).toBeNull();
    state.own = { ...client, missionType: "MT_SURVIVAL" };
    expect(squadMission()).toEqual({ ...state.own, via: null });
  });
});
