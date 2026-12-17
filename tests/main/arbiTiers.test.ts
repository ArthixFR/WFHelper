import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let tmpDir: string;

vi.mock("electron", () => ({
  app: {
    getPath: (name: string) => {
      if (name !== "userData") throw new Error(`unexpected getPath(${name})`);
      return tmpDir;
    },
  },
}));

vi.mock("../../services/logger", () => ({
  withScope: () => ({ info: () => {}, warn: () => {}, error: () => {}, debug: () => {} }),
}));

import {
  arbiTierFor,
  parseArbyTiersScript,
  sanitizeArbiTierMap,
} from "../../config/shared/arbiTiers";
import {
  _resetArbiTiersForTest,
  getArbiTierMap,
  getArbiTiersPayload,
  initArbiTiers,
} from "../../services/arbiTiers";

const SCRIPT = `// Credits to the Arbitration Goons (https://arbi.guide/) for this data.

window.arbyTiers = {
ClanNode22: "A",
SettlementNode11: "C",
SolNode23: "S",
"SolNode42": 'c',
SolNode85: "D",
SolNode99: "Z",
__proto__: "S",
};
`;

describe("parseArbyTiersScript", () => {
  it("reads every node line and skips unknown grades", () => {
    expect(parseArbyTiersScript(SCRIPT)).toEqual({
      ClanNode22: "A",
      SettlementNode11: "C",
      SolNode23: "S",
      SolNode42: "C",
      SolNode85: "D",
    });
  });

  it("gives nothing for a page that is not the tier list", () => {
    expect(parseArbyTiersScript("<!doctype html><html></html>")).toEqual({});
    expect(parseArbyTiersScript("")).toEqual({});
  });
});

describe("sanitizeArbiTierMap", () => {
  it("keeps only node ids with a known grade", () => {
    expect(
      sanitizeArbiTierMap({ SolNode23: "S", SolNode1: "Q", "bad id": "A", SolNode2: 3 }),
    ).toEqual({ SolNode23: "S" });
  });

  it("refuses what is not a map, or holds nothing usable", () => {
    expect(sanitizeArbiTierMap(null)).toBeNull();
    expect(sanitizeArbiTierMap(["S"])).toBeNull();
    expect(sanitizeArbiTierMap({ SolNode1: "Q" })).toBeNull();
  });
});

describe("arbiTierFor", () => {
  const tiers = { SolNode23: "S" } as const;

  it("ranks a node missing from the list as F", () => {
    expect(arbiTierFor(tiers, "SolNode23")).toBe("S");
    expect(arbiTierFor(tiers, "SolNode1")).toBe("F");
  });

  it("gives nothing without a list or a node id", () => {
    expect(arbiTierFor(null, "SolNode23")).toBeNull();
    expect(arbiTierFor(tiers, null)).toBeNull();
    expect(arbiTierFor(tiers, "")).toBeNull();
  });

  it("does not read inherited keys as nodes", () => {
    expect(arbiTierFor(tiers, "constructor")).toBe("F");
    expect(arbiTierFor(tiers, "toString")).toBe("F");
  });
});

describe("arbiTiers service", () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wfh-arbi-tiers-"));
    _resetArbiTiersForTest();
  });

  afterEach(() => {
    _resetArbiTiersForTest();
    vi.unstubAllGlobals();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("fetches the list on first read and caches it on disk", async () => {
    const fetchMock = vi.fn(async () => new Response(SCRIPT, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const payload = await getArbiTiersPayload();
    expect(payload.tiers?.SolNode23).toBe("S");
    expect(payload.fetchedAt).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // A fresh list is served from memory.
    await getArbiTiersPayload();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const cached = JSON.parse(fs.readFileSync(path.join(tmpDir, "arbi-tiers-cache.json"), "utf8"));
    expect(cached.tiers.SolNode23).toBe("S");
  });

  it("serves the disk cache when the fetch fails", async () => {
    fs.writeFileSync(
      path.join(tmpDir, "arbi-tiers-cache.json"),
      JSON.stringify({ fetchedAt: 1, tiers: { SolNode25: "S", SolNode1: "nope" } }),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("down", { status: 503 })),
    );

    initArbiTiers();
    expect(getArbiTierMap()).toEqual({ SolNode25: "S" });
    const payload = await getArbiTiersPayload();
    expect(payload.tiers).toEqual({ SolNode25: "S" });
    expect(payload.fetchedAt).toBe(1);
  });

  it("gives no list when nothing was ever fetched, and waits before retrying", async () => {
    const fetchMock = vi.fn(async () => new Response("<html></html>", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    expect((await getArbiTiersPayload()).tiers).toBeNull();
    expect((await getArbiTiersPayload()).tiers).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
