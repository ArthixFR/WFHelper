import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchBackendRaw: vi.fn(),
  isBackendLiteConfigured: vi.fn(() => true),
  invoke: vi.fn(),
}));

vi.mock("../../../../src/lib/wfm/backendLite.js", () => ({
  fetchBackendRaw: mocks.fetchBackendRaw,
  isBackendLiteConfigured: mocks.isBackendLiteConfigured,
}));
vi.mock("../../../../src/lib/ipc.js", () => ({
  invoke: mocks.invoke,
}));
vi.mock("../../../../src/lib/log.js", () => ({
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

import {
  loadNatahgasaWares,
  resetNatahgasaWaresCacheForTest,
  resolveNatahgasaWares,
} from "../../../../src/lib/world/natahgasaWares.js";
import { buildItemNameIndex } from "../../../../src/lib/world/nightwaveOfferings.js";
import {
  isNatahgasaListCurrent,
  natahgasaWeekStartMs,
  parseNatahgasaWaresDoc,
} from "../../../../config/shared/natahgasaWares.js";
import type { ItemDbEntry } from "../../../../src/types/inventory.js";

const STORAGE_KEY = "wf_natahgasa_wares_v1";
const NOW = Date.parse("2026-12-19T10:00:00.000Z");
const LISTED = Date.parse("2026-12-18T18:23:39.000Z");

function stubStorage(seed: Record<string, string> = {}): Map<string, string> {
  const mem = new Map(Object.entries(seed));
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => mem.get(key) ?? null,
    setItem: (key: string, value: string) => void mem.set(key, value),
  });
  return mem;
}

function payload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ok: true,
    generatedAt: NOW,
    source: "wiki",
    listedSince: LISTED,
    wares: [
      {
        name: "Riven Splicer",
        link: "Riven Splicer",
        prices: [
          { currency: "Universal Amniotika", count: 40 },
          { currency: "Sentient Vitalizer", count: 500 },
        ],
      },
      {
        name: "5 X 20000 Kuva",
        link: "Kuva",
        prices: [{ currency: "Chips", count: 10000 }],
      },
      { name: "5 X Vosfor Cache", link: "Vosfor Cache", prices: [] },
    ],
    ...overrides,
  };
}

function jsonResponse(body: unknown, headers: Record<string, string> = {}): Response {
  return {
    status: 200,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    json: async () => body,
  } as unknown as Response;
}

beforeEach(() => {
  resetNatahgasaWaresCacheForTest();
  mocks.fetchBackendRaw.mockReset();
  mocks.invoke.mockReset();
  mocks.invoke.mockResolvedValue(null);
  mocks.isBackendLiteConfigured.mockReturnValue(true);
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("parseNatahgasaWaresDoc", () => {
  it("accepts the worker payload", () => {
    const doc = parseNatahgasaWaresDoc(payload());

    expect(doc?.listedSince).toBe(LISTED);
    expect(doc?.wares[0]).toEqual({
      name: "Riven Splicer",
      link: "Riven Splicer",
      prices: [
        { currency: "Universal Amniotika", count: 40 },
        { currency: "Sentient Vitalizer", count: 500 },
      ],
    });
  });

  it("rejects missing dates and empty lists, and drops bad rows and prices", () => {
    expect(parseNatahgasaWaresDoc(null)).toBeNull();
    expect(parseNatahgasaWaresDoc(payload({ listedSince: 0 }))).toBeNull();
    expect(parseNatahgasaWaresDoc(payload({ generatedAt: "today" }))).toBeNull();
    expect(parseNatahgasaWaresDoc(payload({ wares: [] }))).toBeNull();

    const doc = parseNatahgasaWaresDoc(
      payload({
        wares: [
          { name: "", link: "x", prices: [] },
          {
            name: "Omni Forma",
            prices: [
              { currency: "Chips", count: -1 },
              { currency: "", count: 5 },
              { currency: "Chips", count: 1.5 },
              { currency: "Chips", count: "315000" },
            ],
          },
        ],
      }),
    );
    expect(doc?.wares).toEqual([
      { name: "Omni Forma", link: "Omni Forma", prices: [{ currency: "Chips", count: 315000 }] },
    ]);
  });
});

describe("weekly window", () => {
  it("starts on Monday 00:00 UTC", () => {
    expect(new Date(natahgasaWeekStartMs(NOW)).toISOString()).toBe("2026-12-14T00:00:00.000Z");
    const monday = Date.parse("2026-12-21T00:00:00.000Z");
    expect(natahgasaWeekStartMs(monday)).toBe(monday);
  });

  it("treats a list older than the last reset as last week's", () => {
    const doc = parseNatahgasaWaresDoc(payload());
    if (!doc) throw new Error("fixture");

    expect(isNatahgasaListCurrent(doc, NOW)).toBe(true);
    expect(isNatahgasaListCurrent(doc, Date.parse("2026-12-21T00:00:00.000Z"))).toBe(false);
  });
});

describe("resolveNatahgasaWares", () => {
  const db: Record<string, ItemDbEntry> = {
    "/Lotus/Types/Items/MiscItems/RivenSplicer": {
      name: "Riven Splicer",
      displayName: "Épisseur de Riven",
      imageUrl: "splicer.png",
    },
    "/Lotus/Types/Items/MiscItems/Kuva": { name: "Kuva", imageUrl: "kuva.png" },
    "/Lotus/Types/Gameplay/TauFornax/Resources/TauFornaxResourceChips": {
      name: "Chips",
      displayName: "Jetons",
      imageUrl: "chips.png",
    },
  };

  it("localizes resolved names, keeps the wiki count and leaves unknown wares as captioned", () => {
    const doc = parseNatahgasaWaresDoc(payload());
    if (!doc) throw new Error("fixture");
    const views = resolveNatahgasaWares(doc.wares, db, buildItemNameIndex(db));

    expect(views.map((view) => [view.label, view.uniqueName, view.imageUrl])).toEqual([
      ["Épisseur de Riven", "/Lotus/Types/Items/MiscItems/RivenSplicer", "splicer.png"],
      ["5 × 20000 Kuva", "/Lotus/Types/Items/MiscItems/Kuva", "kuva.png"],
      ["5 X Vosfor Cache", null, null],
    ]);
    expect(views[1].prices).toEqual([
      { currency: "Chips", label: "Jetons", count: 10000, imageUrl: "chips.png" },
    ]);
    expect(views[0].prices[0]).toEqual({
      currency: "Universal Amniotika",
      label: "Universal Amniotika",
      count: 40,
      imageUrl: null,
    });
  });
});

describe("loadNatahgasaWares", () => {
  it("fetches once, stores the copy and reuses it within the hour", async () => {
    const mem = stubStorage();
    mocks.fetchBackendRaw.mockResolvedValue(jsonResponse(payload(), { etag: '"w1"' }));

    expect((await loadNatahgasaWares())?.wares).toHaveLength(3);
    expect(await loadNatahgasaWares()).not.toBeNull();
    expect(mocks.fetchBackendRaw).toHaveBeenCalledTimes(1);
    expect(mocks.fetchBackendRaw.mock.calls[0][0]).toBe("/v1/natahgasa-wares");
    expect(JSON.parse(mem.get(STORAGE_KEY) ?? "{}")).toMatchObject({ etag: '"w1"' });
  });

  it("revalidates after an hour so a long session sees the new week", async () => {
    stubStorage();
    mocks.fetchBackendRaw.mockResolvedValue(jsonResponse(payload(), { etag: '"w1"' }));
    await loadNatahgasaWares();

    vi.setSystemTime(NOW + 60 * 60 * 1000 + 1);
    mocks.fetchBackendRaw.mockResolvedValue({
      status: 304,
      headers: { get: () => null },
    } as unknown as Response);
    expect(await loadNatahgasaWares()).not.toBeNull();
    expect(mocks.fetchBackendRaw).toHaveBeenCalledTimes(2);
    expect(mocks.fetchBackendRaw.mock.calls[1][1]).toMatchObject({
      headers: { "If-None-Match": '"w1"' },
    });
  });

  it("reads the wiki through the main process when the backend has no list", async () => {
    const mem = stubStorage();
    mocks.fetchBackendRaw.mockResolvedValue(jsonResponse({ ok: false, error: "not_found" }, {}));
    mocks.invoke.mockResolvedValue(payload());

    expect((await loadNatahgasaWares())?.wares).toHaveLength(3);
    expect(mocks.invoke).toHaveBeenCalledWith("getNatahgasaWares");
    expect(JSON.parse(mem.get(STORAGE_KEY) ?? "{}")).toMatchObject({ etag: null });
  });

  it("prefers the backend list and leaves the wiki alone", async () => {
    stubStorage();
    mocks.fetchBackendRaw.mockResolvedValue(jsonResponse(payload()));

    await loadNatahgasaWares();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it("falls back to the stored copy when both sources fail, and to null without one", async () => {
    stubStorage({
      [STORAGE_KEY]: JSON.stringify({
        savedAt: NOW - 2 * 60 * 60 * 1000,
        etag: null,
        doc: payload(),
      }),
    });
    mocks.fetchBackendRaw.mockRejectedValue(new Error("offline"));
    mocks.invoke.mockRejectedValue(new Error("offline"));
    expect((await loadNatahgasaWares())?.listedSince).toBe(LISTED);

    resetNatahgasaWaresCacheForTest();
    stubStorage();
    expect(await loadNatahgasaWares()).toBeNull();
  });

  it("goes straight to the wiki when no backend is configured", async () => {
    stubStorage();
    mocks.isBackendLiteConfigured.mockReturnValue(false);
    mocks.invoke.mockResolvedValue(payload());

    expect(await loadNatahgasaWares()).not.toBeNull();
    expect(mocks.fetchBackendRaw).not.toHaveBeenCalled();
  });
});
