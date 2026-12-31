import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import type { PtRunRecord } from "../../config/shared/profitTakerTypes";
import { createProfitTakerParser } from "../../services/profitTakerParser";
import { readSharedPtRun, toSharedPtRun } from "../../services/sharedPtRun";
import { decodeMessage, encodeMessage } from "../../services/squadProtocol";

function hostedRun(): PtRunRecord {
  const parser = createProfitTakerParser();
  const file = path.join(__dirname, "../fixtures/pt/host-single-run.log");
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) parser.feedLine(line);
  const {
    confirmed: _confirmed,
    hostTelemetry: _telemetry,
    hostMigration: _migration,
    flightUnreliable: _flight,
    ...run
  } = parser.finalize()!;
  return {
    ...run,
    id: "2026-12-31_20-00-00",
    startedAt: 1,
    endedAt: 2,
    logFile: "2026-12-31_20-00-00.log.gz",
    logSizeBytes: 900,
    endReason: "completed",
    source: "live",
    notes: "private",
  };
}

describe("a shared Profit-Taker run", () => {
  it("carries every phase of a real run, and nothing of the sender's own", () => {
    const run = hostedRun();
    const shared = toSharedPtRun(run)!;
    expect(shared.phases).toEqual(run.phases);
    expect(shared.phases).toHaveLength(4);
    expect(shared).toMatchObject({ durationSec: run.durationSec, players: run.players });
    for (const own of ["notes", "logFile", "id", "startedAt"]) {
      expect(shared).not.toHaveProperty(own);
    }
    const message = { type: "profit-taker-run" as const, run: shared };
    expect(decodeMessage(encodeMessage(message))).toEqual(message);
  });

  it("leaves out a name no app would take rather than the whole run", () => {
    const shared = toSharedPtRun({ ...hostedRun(), players: ["Host Player", "<b>x</b>"] });
    expect(shared?.players).toEqual(["Host Player"]);
  });

  it("refuses a run with anything out of place", () => {
    const run = toSharedPtRun(hostedRun())!;
    const [first, ...others] = run.phases;
    const phase = (change: object) => ({ ...run, phases: [{ ...first, ...change }, ...others] });
    for (const broken of [
      null,
      { ...run, phases: [] },
      { ...run, phases: Array(9).fill(first) },
      { ...run, durationSec: -1 },
      { ...run, complete: "yes" },
      { ...run, endReason: "won" },
      { ...run, players: ["a", "b", "c", "d", "e"] },
      phase({ index: 5 }),
      phase({ shields: [{ element: "<i>", seconds: 1 }] }),
      phase({ legs: [{ leg: "tail", seconds: 1 }] }),
    ]) {
      expect(() => readSharedPtRun(broken)).toThrow();
    }
  });
});
