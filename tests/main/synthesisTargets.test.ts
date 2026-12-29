import { afterEach, describe, expect, it, vi } from "vitest";

import type { SynthesisTarget } from "../../config/shared/synthesisTypes";
import { readPepDict, readPepExport } from "../../services/bundledGameData";
import { DEFAULT_GAME_LOCALE, setGameLocale } from "../../services/gameLocale";
import { getSpawnNodes } from "../../services/spawnNodes";
import {
  createSynthesisAnnouncer,
  currentSynthesisTarget,
  SYNTHESIS_LOCATIONS,
  synthesisMissions,
} from "../../services/synthesisTargets";

vi.mock("electron", () => ({
  app: { getPath: () => "unused" },
}));

const NOW = Date.UTC(2026, 11, 28, 12);
const TODAY = NOW - 60_000;
const YESTERDAY = Date.UTC(2026, 11, 27, 23, 59);
const BOILER = "/Lotus/Language/Game/InfestedAncientPuss";
const HEAVY_GUNNER = "/Lotus/Language/Game/GrineerBombardMinigun";
const ACCEPT = "Script [Info]: TennoHubScreenLauncher.lua: PlaySimarisDialog(AcceptDailyTask)";

const task = (EnemyLocTag: string, extra: Record<string, unknown> = {}) => ({
  EnemyTypes: [],
  EnemyLocTag,
  ScansRequired: 4,
  ...extra,
});

afterEach(() => {
  setGameLocale(DEFAULT_GAME_LOCALE);
});

describe("synthesis locations", () => {
  it("names every target the way the game does", () => {
    const dict = readPepDict("en") as Record<string, string>;
    const { avatars } = readPepExport("ExportEnemies") as unknown as {
      avatars: Record<string, { name?: string }>;
    };
    const names = new Set(Object.values(avatars).map((avatar) => dict[avatar.name ?? ""]));
    expect(Object.keys(SYNTHESIS_LOCATIONS).filter((name) => !names.has(name))).toEqual([]);
  });

  it("finds every listed mission on the star chart, once", () => {
    const labels = getSpawnNodes().map((node) => `${node.nodeEn} (${node.planetEn})`.toLowerCase());
    const listed = new Set(Object.values(SYNTHESIS_LOCATIONS).flat());
    const unmatched = [...listed].filter(
      (place) => labels.filter((label) => label === place.toLowerCase()).length !== 1,
    );
    expect(unmatched).toEqual([]);
    for (const [name, places] of Object.entries(SYNTHESIS_LOCATIONS)) {
      expect(synthesisMissions(name, getSpawnNodes()), name).toHaveLength(places.length);
    }
  });

  it("lists captures first, then the higher level", () => {
    const rows = synthesisMissions("Boiler", getSpawnNodes());
    expect(rows.map((row) => [row.node, row.missionKey])).toEqual([
      ["Isos", "MT_CAPTURE"],
      ["Horend", "MT_CAPTURE"],
      ["Cholistan", "MT_EXCAVATE"],
    ]);
  });
});

describe("currentSynthesisTarget", () => {
  it("counts an accepted task without a Scans field as not scanned yet", () => {
    const target = currentSynthesisTarget(
      { LibraryActiveDailyTaskInfo: task(BOILER) },
      YESTERDAY,
      NOW,
    );
    expect(target).toMatchObject({ name: "Boiler", accepted: true, scans: 0, scansRequired: 4 });
  });

  it("prefers the accepted task over a different offer", () => {
    const target = currentSynthesisTarget(
      {
        LibraryActiveDailyTaskInfo: task(HEAVY_GUNNER, { Scans: 2 }),
        LibraryAvailableDailyTaskInfo: task(BOILER),
      },
      TODAY,
      NOW,
    );
    expect(target).toMatchObject({ name: "Heavy Gunner", accepted: true, scans: 2 });
  });

  it("ignores an offer read before the daily reset", () => {
    const inventory = { LibraryAvailableDailyTaskInfo: task(BOILER) };
    expect(currentSynthesisTarget(inventory, TODAY, NOW)).toMatchObject({
      name: "Boiler",
      accepted: false,
    });
    expect(currentSynthesisTarget(inventory, YESTERDAY, NOW)).toBeNull();
    expect(currentSynthesisTarget(inventory, null, NOW)).toBeNull();
  });

  it("names the target and its missions in the game language", () => {
    setGameLocale("fr");
    const target = currentSynthesisTarget(
      { LibraryAvailableDailyTaskInfo: task(BOILER) },
      TODAY,
      NOW,
    );
    expect(target?.name).toBe("Éclabousseur");
    expect(target?.missions.map((mission) => mission.planet)).toContain("Éris");
  });

  it("returns nothing for a missing or unreadable task", () => {
    expect(currentSynthesisTarget(null, TODAY, NOW)).toBeNull();
    expect(
      currentSynthesisTarget({ LibraryActiveDailyTaskInfo: { ScansRequired: 4 } }, TODAY, NOW),
    ).toBeNull();
  });
});

describe("createSynthesisAnnouncer", () => {
  function setup(data: Record<string, unknown>, modifiedAt = TODAY) {
    const inventory = { data, modifiedAt };
    const shown: SynthesisTarget[] = [];
    const announcer = createSynthesisAnnouncer({
      inventory: () => inventory,
      now: () => NOW,
      present: (target) => shown.push(target),
    });
    return { announcer, inventory, shown };
  }

  it("shows the offer at once and not again when the inventory confirms it", () => {
    const { announcer, inventory, shown } = setup({ LibraryAvailableDailyTaskInfo: task(BOILER) });
    expect(announcer.onLine(ACCEPT)).toBe(true);
    expect(shown.map((target) => [target.name, target.accepted])).toEqual([["Boiler", true]]);

    inventory.data = { LibraryActiveDailyTaskInfo: task(BOILER) };
    announcer.onInventory();
    expect(shown).toHaveLength(1);
  });

  it("waits for the next inventory when the offer is from yesterday", () => {
    const { announcer, inventory, shown } = setup(
      { LibraryAvailableDailyTaskInfo: task(BOILER) },
      YESTERDAY,
    );
    announcer.onLine(ACCEPT);
    expect(shown).toEqual([]);

    inventory.data = { LibraryActiveDailyTaskInfo: task(HEAVY_GUNNER) };
    announcer.onInventory();
    expect(shown.map((target) => target.name)).toEqual(["Heavy Gunner"]);
  });

  it("does not take an older, half-scanned task for the accepted one", () => {
    const { announcer, inventory, shown } = setup({}, YESTERDAY);
    announcer.onLine(ACCEPT);
    inventory.data = { LibraryActiveDailyTaskInfo: task(BOILER, { Scans: 4 }) };
    announcer.onInventory();
    expect(shown).toEqual([]);
  });

  it("stays quiet once a mission started, and for other lines", () => {
    const { announcer, inventory, shown } = setup({}, YESTERDAY);
    expect(announcer.onLine(ACCEPT.replace("Accept", "Present"))).toBe(false);
    announcer.onLine(ACCEPT);
    announcer.onMissionStart();
    inventory.data = { LibraryActiveDailyTaskInfo: task(BOILER) };
    announcer.onInventory();
    expect(shown).toEqual([]);
  });
});
