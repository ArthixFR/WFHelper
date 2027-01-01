import { afterEach, describe, expect, it, vi } from "vitest";

import { recentTradeDate } from "../../e2e/tradeDates";

describe("recentTradeDate", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sits two days back for most of the year", () => {
    expect(recentTradeDate(new Date("2027-06-15T18:30:00Z"))).toEqual(
      new Date("2027-06-13T18:30:00Z"),
    );
  });

  // Each time zone changes year on its own side of UTC.
  it.each([
    ["UTC", "2027-01-01T00:00:01Z", "2027-01-01T00:00:00Z"],
    ["UTC", "2027-01-02T09:00:00Z", "2027-01-01T00:00:00Z"],
    ["Europe/Paris", "2026-12-31T23:30:00Z", "2026-12-31T23:00:00Z"],
    ["Europe/Paris", "2027-01-01T21:46:00Z", "2027-01-01T00:00:00Z"],
    ["America/New_York", "2027-01-01T01:00:00Z", "2027-01-01T00:00:00Z"],
    ["America/New_York", "2027-01-01T18:00:00Z", "2027-01-01T05:00:00Z"],
  ])("is in the local and the UTC year at the new year, in %s at %s", (tz, at, expected) => {
    vi.stubEnv("TZ", tz);
    const now = new Date(at);
    const date = recentTradeDate(now);
    expect(date).toEqual(new Date(expected));
    expect(date.getFullYear()).toBe(now.getFullYear());
    expect(date.getUTCFullYear()).toBe(now.getUTCFullYear());
  });
});
