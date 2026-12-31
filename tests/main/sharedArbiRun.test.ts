import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import type { ArbiRunRecord } from "../../config/shared/arbiTypes";
import { createArbiParser } from "../../services/arbiRunParser";
import { readSharedArbiRun, toSharedArbiRun } from "../../services/sharedArbiRun";
import { decodeMessage, encodeMessage } from "../../services/squadProtocol";

function hostedRun(fixture: string): ArbiRunRecord {
  const parser = createArbiParser();
  const file = path.join(__dirname, "../fixtures/arbi", fixture);
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) parser.feedLine(line);
  const parsed = parser.finalize()!;
  return {
    ...parsed,
    id: "2026-12-31_20-00-00",
    startedAt: 1,
    endedAt: 2,
    vitusActual: 12,
    logFile: "2026-12-31_20-00-00.log.gz",
    logSizeBytes: 900,
    endReason: "mission-end",
    source: "live",
    notes: "private",
  };
}

const DEFENSE = hostedRun("stoefler-defense-ee.log");

describe("a shared arbitration run", () => {
  it("carries the figures and charts of a real run, whole, and nothing of the sender's own", () => {
    for (const fixture of ["stoefler-defense-ee.log", "rhea-interception-ee.log"]) {
      const run = hostedRun(fixture);
      const shared = toSharedArbiRun(run)!;
      expect(shared.stats).toEqual(run.stats);
      expect(shared).toMatchObject({ rotations: run.rotations, drones: run.drones });
      for (const own of ["notes", "vitusActual", "logFile", "players", "node", "id"]) {
        expect(shared).not.toHaveProperty(own);
      }
      const message = { type: "arbitration-run" as const, run: shared };
      expect(decodeMessage(encodeMessage(message))).toEqual(message);
    }
  });

  it("refuses a run with anything out of place", () => {
    const run = toSharedArbiRun(DEFENSE)!;
    const stats = (change: object) => ({ ...run, stats: { ...run.stats, ...change } });
    for (const broken of [
      null,
      { ...run, missionType: "raid" },
      { ...run, solNode: "<b>" },
      { ...run, drones: -1 },
      { ...run, stats: undefined },
      stats({ droneTimestamps: "all" }),
      stats({ droneTimestamps: Array(20_001).fill(1) }),
      stats({ droneTimestamps: [1, null] }),
      stats({ expectedVitusMean: Number.MAX_VALUE }),
      stats({ saturationBuckets: [{ minCount: 0, label: "<img>", seconds: 1, pct: 1 }] }),
      stats({ waves: [{ index: 1, durationSec: 5, saturationPct: 900 }] }),
      stats({ spawnPoints: [{ id: "a b", x: 0, y: 0, z: 0, count: 1 }] }),
      stats({ spawnPoints: [{ id: "/a", x: 0, y: 1e9, z: 0, count: 1 }] }),
    ]) {
      expect(() => readSharedArbiRun(broken)).toThrow();
    }
  });

  it("is not sent when a friend's app would refuse it", () => {
    expect(toSharedArbiRun({ ...DEFENSE, durationSec: Number.NaN })).toBeNull();
  });
});
