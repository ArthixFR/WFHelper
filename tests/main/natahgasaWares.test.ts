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

import { _resetNatahgasaWaresForTest, getNatahgasaWares } from "../../services/natahgasaWares";

const NOW = Date.parse("2026-12-19T10:00:00.000Z");
const REVISION_AT = "2026-12-18T18:23:39Z";
const CACHE_FILE = "natahgasa-wares-cache.json";

const PAGE = `===Wares===
{{CustomCollapsible|Wares|Natahgasa}}
{{OfferingsBox|RivenCipher.png|Veiled Riven Cipher|Veiled Riven Cipher|Chips|10000|currency2=Hydraulystic Fluid|cost2=40}}
{{OfferingsBox|RivenSplicer.png|Riven Splicer|Riven Splicer|Universal Amniotika|40|currency2=Sentient Vitalizer|cost2=500}}
{{OfferingsBox|Kuva.png|Kuva|5 X 20000 Kuva|Chips|10000|currency2=Sentient Vitalizer|cost2=450}}
{{CustomCollapsible/End}}`;

function apiResponse(content: string, timestamp = REVISION_AT): Response {
  return new Response(
    JSON.stringify({
      query: {
        pages: [{ title: "Natahgasa", revisions: [{ timestamp, slots: { main: { content } } }] }],
      },
    }),
    { status: 200 },
  );
}

describe("natahgasaWares service", () => {
  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wfh-natahgasa-"));
    _resetNatahgasaWaresForTest();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    _resetNatahgasaWaresForTest();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("reads the wiki page, dates the list and caches it on disk", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: { headers?: Record<string, string> }) =>
      apiResponse(PAGE),
    );
    vi.stubGlobal("fetch", fetchMock);

    const doc = await getNatahgasaWares();
    expect(doc?.wares.map((ware) => ware.name)).toEqual([
      "Veiled Riven Cipher",
      "Riven Splicer",
      "5 X 20000 Kuva",
    ]);
    expect(doc?.listedSince).toBe(Date.parse(REVISION_AT));
    expect(String(fetchMock.mock.calls[0][0])).toContain("titles=Natahgasa");
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get("user-agent")).toMatch(
      /^WFHelper\//,
    );

    // Within the hour the copy is served without another request.
    await getNatahgasaWares();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const cached = JSON.parse(fs.readFileSync(path.join(tmpDir, CACHE_FILE), "utf8"));
    expect(cached.wares).toHaveLength(3);
  });

  it("keeps listedSince across an unrelated edit after a restart", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => apiResponse(PAGE)),
    );
    await getNatahgasaWares();

    _resetNatahgasaWaresForTest();
    vi.setSystemTime(NOW + 2 * 60 * 60_000);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => apiResponse(PAGE, "2026-12-19T11:00:00Z")),
    );

    expect((await getNatahgasaWares())?.listedSince).toBe(Date.parse(REVISION_AT));
  });

  it("serves the disk cache when the wiki fails and waits before retrying", async () => {
    fs.writeFileSync(
      path.join(tmpDir, CACHE_FILE),
      JSON.stringify({
        generatedAt: NOW - 3 * 60 * 60_000,
        listedSince: NOW - 4 * 60 * 60_000,
        wares: [{ name: "Omni Forma", link: "Omni Forma", prices: [] }],
      }),
    );
    const fetchMock = vi.fn(async () => new Response("Please wait", { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);

    expect((await getNatahgasaWares())?.wares[0].name).toBe("Omni Forma");
    await getNatahgasaWares();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("gives null when the page lost its wares and nothing is cached", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => apiResponse("The page was blanked")),
    );

    expect(await getNatahgasaWares()).toBeNull();
  });
});
