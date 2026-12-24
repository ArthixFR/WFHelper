import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ fetchPriceBySlug: vi.fn(), cached: new Set<string>() }));

vi.mock("../../../../src/lib/wfm/wfmPrice.js", () => ({
  fetchPriceBySlug: mocks.fetchPriceBySlug,
}));
vi.mock("../../../../src/lib/wfm/priceCache.js", () => ({
  getCachedPriceState: (key: string) => (mocks.cached.has(key) ? { status: "ok" } : null),
}));

import { createMissingPriceLoader } from "../../../../src/lib/wfm/missingPrices.js";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("createMissingPriceLoader", () => {
  beforeEach(() => {
    mocks.fetchPriceBySlug.mockReset().mockResolvedValue({ status: "ok" });
    mocks.cached.clear();
  });

  it("asks once for each gap and never for a cached price", async () => {
    mocks.cached.add("serration:rank-v3:r10");
    const loader = createMissingPriceLoader();
    const refs = [
      { slug: "serration", rank: 10 },
      { slug: "arcane_energize", rank: 5 },
      { slug: "forma", rank: null },
    ];
    loader.request(refs);
    loader.request(refs);
    await settle();
    expect(mocks.fetchPriceBySlug.mock.calls).toEqual([
      ["arcane_energize", { rank: 5, priority: "low" }],
      ["forma", { rank: null, priority: "low" }],
    ]);
  });

  it("runs one request at a time and stops with the view", async () => {
    let release = (): void => undefined;
    mocks.fetchPriceBySlug.mockImplementation(
      () => new Promise<void>((resolve) => (release = resolve)),
    );
    const loader = createMissingPriceLoader();
    loader.request([
      { slug: "one", rank: 0 },
      { slug: "two", rank: 0 },
    ]);
    await settle();
    expect(mocks.fetchPriceBySlug).toHaveBeenCalledTimes(1);
    loader.stop();
    release();
    await settle();
    expect(mocks.fetchPriceBySlug).toHaveBeenCalledTimes(1);
  });
});
