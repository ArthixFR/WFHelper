import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let tmpDir: string;

vi.mock("electron", () => ({
  app: { getPath: () => tmpDir, getVersion: () => "1.0.0" },
}));

vi.mock("../../services/logger", () => ({
  withScope: () => ({ info: () => {}, warn: () => {}, error: () => {}, debug: () => {} }),
}));

import {
  _resetAdversaryVendorAlertsForTest,
  checkAdversaryVendorsSoon,
  initAdversaryVendorAlerts,
} from "../../services/adversaryVendorAlerts";
import {
  OVERLAY_SETTINGS_DEFAULTS,
  type AdversaryAlerts,
} from "../../config/runtime/overlaySettings";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
// Ergo Glast turned on the 29th, Eleanor on the 30th at midnight UTC (batch B).
const CODA_START = Date.parse("2026-12-30T00:00:00Z");
const NOW = CODA_START + 14 * 60 * MINUTE;

const ITEM_NAMES: Record<string, string> = {
  livia: "Tenet Livia",
  exec: "Tenet Exec",
  synapse: "Coda Synapse",
  tysis: "Coda Tysis",
};

function weapon(itemType: string, bonus: number): Record<string, unknown> {
  const Value = Math.round(((bonus - 25) / 35) * 0x3fffffff);
  return {
    ItemType: itemType,
    UpgradeFingerprint: JSON.stringify({ buffs: [{ Tag: "InnateMagDamage", Value }] }),
  };
}

interface Sent {
  title: string;
  body: string;
}

let settings: AdversaryAlerts;
let inventory: Record<string, unknown> | null;
let deliverable: boolean;
let sent: Sent[];
let requests: string[];
let edits: { coda: number; tenet: number };
let generatedAt: number;

function start(): void {
  initAdversaryVendorAlerts({
    settings: () => settings,
    inventory: () => inventory,
    itemName: (itemType) => ITEM_NAMES[itemType],
    deliverable: () => deliverable,
    notify: (title, body) => void sent.push({ title, body }),
  });
}

/** Past the start delay, with the requests settled. */
async function firstCheck(): Promise<void> {
  start();
  await vi.advanceTimersByTimeAsync(MINUTE);
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wfh-adversary-"));
  _resetAdversaryVendorAlertsForTest();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  settings = { ...OVERLAY_SETTINGS_DEFAULTS.adversaryAlerts, enabled: true };
  inventory = {
    Melee: [weapon("livia", 25.7), weapon("exec", 60)],
    LongGuns: [weapon("synapse", 55.9)],
    Pistols: [weapon("tysis", 60)],
  };
  deliverable = true;
  sent = [];
  requests = [];
  edits = { coda: CODA_START + 20 * MINUTE, tenet: CODA_START - 20 * 60 * MINUTE };
  generatedAt = NOW - 10 * MINUTE;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      requests.push(url);
      if (url.includes("wiki.warframe.com")) {
        const page = (title: string, at: number): unknown => ({
          title,
          revisions: [{ timestamp: new Date(at).toISOString() }],
        });
        return new Response(
          JSON.stringify({
            query: {
              pages: [page("Coda Weapons", edits.coda), page("Tenet Weapons", edits.tenet)],
            },
          }),
        );
      }
      return new Response(
        JSON.stringify({
          generatedAt,
          coda: {
            batch: "B",
            items: [
              { name: "Coda Synapse", element: "Radiation", bonus: 37 },
              { name: "Coda Tysis", element: "Radiation", bonus: 42.8 },
              { name: "Coda Hirudo", element: "Cold", bonus: 35 },
            ],
          },
          tenet: {
            items: [
              { name: "Tenet Livia", element: "Radiation", bonus: 36.4 },
              { name: "Tenet Exec", element: "Impact", bonus: 30.1 },
            ],
          },
        }),
      );
    }),
  );
});

afterEach(() => {
  _resetAdversaryVendorAlertsForTest();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe("adversary vendor alerts", () => {
  it("makes no request while switched off", async () => {
    settings.enabled = false;
    await firstCheck();
    checkAdversaryVendorsSoon();
    await vi.advanceTimersByTimeAsync(2 * 60 * MINUTE);

    expect(requests).toEqual([]);
    expect(sent).toEqual([]);
  });

  it("reports the bonuses above the owned ones, once per rotation", async () => {
    await firstCheck();
    expect(sent).toEqual([
      {
        title: "Ergo Glast: valence bonus worth buying",
        body: "Tenet Livia 36.4% Radiation (yours 25.7%)",
      },
      {
        title: "Eleanor: valence bonus worth buying",
        body: "Coda Hirudo 35% Cold (not owned)",
      },
    ]);

    const asked = requests.length;
    await vi.advanceTimersByTimeAsync(6 * 60 * MINUTE);
    expect(sent).toHaveLength(2);
    expect(requests).toHaveLength(asked);
  });

  it("stays quiet after a restart in the same rotation", async () => {
    await firstCheck();
    _resetAdversaryVendorAlertsForTest();
    await firstCheck();
    expect(sent).toHaveLength(2);
  });

  it("speaks again at the next rotation, once its table is filled in", async () => {
    settings.coda = false;
    await firstCheck();
    expect(sent).toHaveLength(1);

    const nextTenet = Date.parse("2027-01-02T00:00:00Z");
    vi.setSystemTime(nextTenet + 5 * MINUTE);
    generatedAt = nextTenet + 4 * MINUTE;
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    // The mirror is fresh but the wiki page is still last rotation's.
    expect(sent).toHaveLength(1);

    edits.tenet = Date.now();
    generatedAt = Date.now() + MINUTE;
    await vi.advanceTimersByTimeAsync(90 * MINUTE);
    expect(sent).toHaveLength(2);
  });

  it("waits for a wiki edit to settle and for the mirror to hold it", async () => {
    settings.tenet = false;
    edits.coda = NOW - 5 * MINUTE;
    generatedAt = NOW - 30 * MINUTE;
    await firstCheck();
    // Too recent: the mirror is not even asked.
    expect(requests.every((url) => url.includes("wiki.warframe.com"))).toBe(true);

    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(requests.some((url) => url.includes("/v1/adversary-vendors"))).toBe(true);
    expect(sent).toEqual([]);

    generatedAt = NOW;
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(sent).toHaveLength(1);
  });

  it("adds what a new option brings without repeating the rest", async () => {
    settings.tenet = false;
    await firstCheck();
    expect(sent).toHaveLength(1);

    settings = { ...settings, fusion: true };
    checkAdversaryVendorsSoon();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent.slice(1)).toEqual([
      {
        title: "Eleanor: valence bonus worth buying",
        body: "Coda Synapse 37% Radiation (fuse 55.9% to 60%)",
      },
    ]);
  });

  it("leaves out weapons that are not owned on request", async () => {
    settings.unowned = false;
    await firstCheck();
    expect(sent.map((entry) => entry.title)).toEqual(["Ergo Glast: valence bonus worth buying"]);
  });

  it("keeps the alert for later without an inventory or a channel", async () => {
    const loaded = inventory;
    inventory = null;
    await firstCheck();
    inventory = loaded;
    deliverable = false;
    await vi.advanceTimersByTimeAsync(30 * MINUTE);
    expect(requests).toEqual([]);

    deliverable = true;
    await vi.advanceTimersByTimeAsync(30 * MINUTE);
    expect(sent).toHaveLength(2);
  });

  it("retries after a failed read, at most every ten minutes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        requests.push(url);
        return new Response("no", { status: 503 });
      }),
    );
    await firstCheck();
    expect(requests).toHaveLength(1);
    for (let i = 0; i < 5; i++) {
      checkAdversaryVendorsSoon();
      await vi.advanceTimersByTimeAsync(MINUTE);
    }
    expect(requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(DAY / 24);
    expect(requests.length).toBeGreaterThan(1);
    expect(sent).toEqual([]);
  });
});
