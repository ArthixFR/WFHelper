import { beforeEach, describe, expect, it, vi } from "vitest";

import { request } from "../../services/wfmClient";
import { searchSimilarRivens } from "../../services/wfmRivenSearch";

vi.mock("../../services/wfmClient", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../services/wfmClient")>();
  return { ...actual, request: vi.fn(), requestV2: vi.fn() };
});

const requestMock = vi.mocked(request);

describe("searchSimilarRivens stat filters", () => {
  beforeEach(() => {
    requestMock.mockReset();
    requestMock.mockResolvedValue({ payload: { auctions: [] } });
  });

  // WFM keeps only the first repeated positive_stats/negative_stats key, so every
  // picked stat has to travel in one comma list or the rest are silently dropped.
  it("sends every picked stat in one comma list per polarity", async () => {
    await searchSimilarRivens("rubico", {
      positiveStats: ["critical_chance", "damage"],
      negativeStats: ["zoom"],
    });

    const path = String(requestMock.mock.calls[0]?.[1]);
    expect(path).toContain("positive_stats=critical_chance%2Cdamage");
    expect(path).toContain("negative_stats=zoom");
    expect(path.match(/positive_stats=/g)).toHaveLength(1);
    expect(path.match(/negative_stats=/g)).toHaveLength(1);
  });

  it("omits the stat keys when nothing is picked", async () => {
    await searchSimilarRivens("rubico-prime");

    const path = String(requestMock.mock.calls[0]?.[1]);
    expect(path).not.toContain("positive_stats");
    expect(path).not.toContain("negative_stats");
  });
});

describe("searchSimilarRivens second page", () => {
  const auctions = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, i) => ({
      id: `${prefix}${i}`,
      owner: { ingame_name: "Fixture" },
      buyout_price: 10 + i,
      starting_price: null,
      is_direct_sell: true,
      item: {
        name: "fixture",
        weapon_url_name: "fixture",
        re_rolls: 0,
        mod_rank: 8,
        attributes: [{ url_name: "critical_chance", value: 150, positive: true }],
      },
    }));

  const paths = () => requestMock.mock.calls.map((call) => String(call[1]));

  beforeEach(() => {
    requestMock.mockReset();
  });

  it("spends the second request on the focus buffs when the cheapest page is capped", async () => {
    requestMock.mockImplementation(async (_method, path) => ({
      payload: {
        auctions: String(path).includes("positive_stats") ? auctions("f", 3) : auctions("q", 500),
      },
    }));

    const listings = await searchSimilarRivens("focus-capped", {
      limit: 2000,
      focusPositiveStats: ["critical_chance", "multishot"],
    });

    expect(paths()).toHaveLength(2);
    expect(paths()[1]).toContain("positive_stats=critical_chance%2Cmultishot");
    expect(paths()[1]).toContain("sort_by=price_asc");
    expect(paths().some((path) => path.includes("price_desc"))).toBe(false);
    expect(listings).toHaveLength(503);
    expect(listings[0]).toMatchObject({
      modRank: 8,
      stats: [{ name: "Critical Chance", urlName: "critical_chance", value: 150, positive: true }],
    });

    // Another riven of the weapon reuses the cheapest page and asks only for its own buffs.
    requestMock.mockClear();
    await searchSimilarRivens("focus-capped", { limit: 2000, focusPositiveStats: ["zoom"] });
    expect(paths()).toEqual([expect.stringContaining("positive_stats=zoom")]);
  });

  it("keeps the dearest page when the pool is small or no buffs are given", async () => {
    requestMock.mockResolvedValue({ payload: { auctions: auctions("s", 20) } });
    await searchSimilarRivens("focus-small", { focusPositiveStats: ["critical_chance"] });
    expect(paths()[1]).toContain("sort_by=price_desc");
    expect(paths()[1]).not.toContain("positive_stats");

    requestMock.mockReset();
    requestMock.mockResolvedValue({ payload: { auctions: auctions("c", 500) } });
    await searchSimilarRivens("no-focus-capped");
    expect(paths()).toHaveLength(2);
    expect(paths()[1]).toContain("sort_by=price_desc");
  });
});
