// Simaris' daily synthesis target and the missions that spawn it. The inventory
// names the target, both while it is only offered and once it is accepted.

import { toFiniteNumber } from "../config/shared/numeric";
import type { SpawnNode } from "../config/shared/spawnNodeTypes";
import type { SynthesisMission, SynthesisTarget } from "../config/shared/synthesisTypes";
import { loadRegionTranslation, localizedDictValue, resolveDict } from "./regionNames";
import { getSpawnNodes } from "./spawnNodes";

const DAY_MS = 24 * 60 * 60 * 1000;

/** "Synthesis Target Location List" of https://wiki.warframe.com/w/Synthesis (CC
 *  BY-NC-SA 3.0), read on 2026-12-28. Keys are the game's English enemy names. */
export const SYNTHESIS_LOCATIONS: Readonly<Record<string, readonly string[]>> = {
  "Ancient Disruptor": ["Tikal (Earth)", "Terminus (Mercury)", "Isos (Eris)"],
  "Ancient Healer": ["Hepit (Void)"],
  "Anti Moa": ["Valefor (Europa)", "Baal (Europa)", "Zeipel (Lua)"],
  "Arid Eviscerator": ["Ara (Mars)"],
  Ballista: ["Mantle (Earth)", "Lex (Ceres)"],
  Boiler: ["Cholistan (Europa)", "Isos (Eris)", "Horend (Deimos)"],
  Bombard: ["Lex (Ceres)", "Nuovo (Ceres)", "Ker (Ceres)", "Exta (Ceres)", "Bode (Ceres)"],
  "Brood Mother": ["Tikal (Earth)", "Gabii (Ceres)", "Assur (Uranus)", "Isos (Eris)"],
  Butcher: ["Caloris (Mercury)", "Elion (Mercury)", "Rusalka (Sedna)", "Mantle (Earth)"],
  Charger: ["Terminus (Mercury)", "M Prime (Mercury)", "Isos (Eris)"],
  Commander: ["Telesto (Saturn)"],
  "Corrupted Ancient": ["Hepit (Void)", "Stribog (Void)", "Ani (Void)"],
  "Corrupted Bombard": ["Oxomoco (Void)", "Marduk (Void)", "Aten (Void)"],
  "Corrupted Butcher": ["Hepit (Void)", "Teshub (Void)"],
  "Corrupted Crewman": ["Hepit (Void)", "Teshub (Void)"],
  "Corrupted Heavy Gunner": ["Hepit (Void)", "Teshub (Void)", "Ukko (Void)"],
  "Corrupted Lancer": ["Hepit (Void)", "Ukko (Void)"],
  "Corrupted Nullifier": ["Oxomoco (Void)", "Marduk (Void)"],
  Crawler: ["Isos (Eris)", "Tikal (Earth)", "Armaros (Europa)", "Brugia (Eris)"],
  Crewman: ["Copernicus (Lua)"],
  "Drahk Master": ["Cassini (Saturn)", "Anthe (Saturn)"],
  "Elite Crewman": ["Copernicus (Lua)", "Zeipel (Lua)"],
  Eviscerator: ["Ara (Mars)", "Lex (Ceres)", "Ker (Ceres)"],
  "Frontier Seeker": ["E Prime (Earth)", "Lex (Ceres)", "Nuovo (Ceres)", "Kelpie (Sedna)"],
  "Fusion Moa": ["Unda (Venus)", "Kokabiel (Europa)", "Abaddon (Europa)", "Galatea (Neptune)"],
  Guardsman: ["Lex (Ceres)", "Nuovo (Ceres)", "Ludi (Ceres)"],
  "Heavy Gunner": ["Elion (Mercury)", "Caloris (Mercury)", "Lex (Ceres)", "Rusalka (Sedna)"],
  Hellion: ["Ara (Mars)", "Lex (Ceres)", "Rusalka (Sedna)"],
  Lancer: [
    "Cambria (Earth)",
    "Caloris (Mercury)",
    "Pantheon (Mercury)",
    "Elion (Mercury)",
    "Cassini (Saturn)",
    "Kappa (Sedna)",
  ],
  Leaper: ["Isos (Eris)", "Tikal (Earth)"],
  Moa: ["Venera (Venus)", "Linea (Venus)", "E Gate (Venus)"],
  Napalm: ["Cassini (Saturn)", "Selkie (Sedna)", "Naga (Sedna)"],
  "Nullifier Crewman": ["Abaddon (Europa)", "Orias (Europa)", "Regna (Pluto)"],
  Runner: ["Saxis (Eris)", "Phlegyas (Deimos)"],
  Scorch: ["Cassini (Saturn)", "Dione (Saturn)", "Numa (Saturn)", "Anthe (Saturn)"],
  Scorpion: ["Lex (Ceres)", "Cassini (Saturn)", "Numa (Saturn)", "Plato (Lua)"],
  Seeker: ["E Prime (Earth)", "Lex (Ceres)", "Nuovo (Ceres)", "Kelpie (Sedna)"],
  "Shield Lancer": [
    "Pantheon (Mercury)",
    "Caloris (Mercury)",
    "Elion (Mercury)",
    "Cassini (Saturn)",
  ],
  "Swarm Mutalist Moa": ["Armaros (Europa)", "Isos (Eris)", "Brugia (Eris)"],
  Trooper: ["Mantle (Earth)", "E Prime (Earth)", "Numa (Saturn)", "Cassini (Saturn)"],
};

/** Quickest to run first. */
const MISSION_ORDER: readonly string[] = [
  "MT_CAPTURE",
  "MT_EXTERMINATION",
  "MT_RESCUE",
  "MT_SABOTAGE",
  "MT_INTEL",
  "MT_ASSASSINATION",
  "MT_RETRIEVAL",
  "MT_MOBILE_DEFENSE",
  "MT_ARTIFACT",
  "MT_EXCAVATE",
  "MT_SURVIVAL",
];

const missionRank = (key: string): number => {
  const rank = MISSION_ORDER.indexOf(key);
  return rank < 0 ? MISSION_ORDER.length : rank;
};

const nameKey = (value: string): string => value.toLowerCase().replace(/[^a-z0-9()]+/g, "");

const LOCATIONS_BY_NAME = new Map(
  Object.entries(SYNTHESIS_LOCATIONS).map(([name, places]) => [
    nameKey(name),
    new Set(places.map(nameKey)),
  ]),
);

export function synthesisMissions(
  enemyNameEn: string,
  nodes: readonly SpawnNode[],
): SynthesisMission[] {
  const places = LOCATIONS_BY_NAME.get(nameKey(enemyNameEn));
  if (!places) return [];
  return nodes
    .filter((node) => places.has(nameKey(`${node.nodeEn} (${node.planetEn})`)))
    .sort(
      (a, b) =>
        missionRank(a.missionKey) - missionRank(b.missionKey) ||
        // A scan pays more standing on a higher-level target.
        b.maxLevel - a.maxLevel ||
        a.nodeEn.localeCompare(b.nodeEn),
    )
    .map(({ nodeId, node, planet, missionKey, mission, minLevel, maxLevel }) => ({
      nodeId,
      node,
      planet,
      missionKey,
      mission,
      minLevel,
      maxLevel,
    }));
}

function readTask(value: unknown, accepted: boolean): SynthesisTarget | null {
  if (!value || typeof value !== "object") return null;
  const info = value as Record<string, unknown>;
  const scansRequired = toFiniteNumber(info.ScansRequired);
  const tag = info.EnemyLocTag;
  if (typeof tag !== "string" || scansRequired === null || scansRequired <= 0) return null;
  const nameEn = resolveDict(loadRegionTranslation().dict, tag);
  if (!nameEn) return null;
  return {
    tag,
    name: localizedDictValue(tag) ?? nameEn,
    accepted,
    // DE leaves Scans out until the first scan.
    scans: accepted ? Math.max(0, toFiniteNumber(info.Scans) ?? 0) : 0,
    scansRequired,
    missions: synthesisMissions(nameEn, getSpawnNodes()),
  };
}

type Inventory = Record<string, unknown> | null | undefined;

/** The target Simaris offers. It changes at 00:00 UTC, so an inventory read before
 *  that names yesterday's and counts as unknown. */
function offeredTarget(
  inventory: Inventory,
  modifiedAt: number | null,
  nowMs: number,
): SynthesisTarget | null {
  const dayStart = Math.floor(nowMs / DAY_MS) * DAY_MS;
  if (modifiedAt === null || modifiedAt < dayStart) return null;
  return readTask(inventory?.LibraryAvailableDailyTaskInfo, false);
}

/** The accepted target, which stays until it is handed in, else today's offer. */
export function currentSynthesisTarget(
  inventory: Inventory,
  modifiedAt: number | null,
  nowMs: number,
): SynthesisTarget | null {
  return (
    readTask(inventory?.LibraryActiveDailyTaskInfo, true) ??
    offeredTarget(inventory, modifiedAt, nowMs)
  );
}

const ACCEPT_LINE = /PlaySimarisDialog\(AcceptDailyTask\)/i;

interface AnnouncerDeps {
  inventory: () => { data: Inventory; modifiedAt: number | null };
  now: () => number;
  present: (target: SynthesisTarget) => void;
}

/** Announces the target when the log shows it accepted. The log does not name it:
 *  the offer in the last inventory does, and when that one is missing or out of
 *  date the next inventory settles it, unless a mission started in the meantime. */
export function createSynthesisAnnouncer(deps: AnnouncerDeps) {
  let awaiting: { shown: string | null } | null = null;

  return {
    onLine(line: string): boolean {
      if (!ACCEPT_LINE.test(line)) return false;
      const { data, modifiedAt } = deps.inventory();
      const offer = offeredTarget(data, modifiedAt, deps.now());
      awaiting = { shown: offer?.tag ?? null };
      if (offer) deps.present({ ...offer, accepted: true });
      return true;
    },
    onInventory(): void {
      if (!awaiting) return;
      const active = readTask(deps.inventory().data?.LibraryActiveDailyTaskInfo, true);
      // Scans on it mean a task from before this one was accepted.
      if (!active || active.scans > 0) return;
      const { shown } = awaiting;
      awaiting = null;
      if (active.tag !== shown) deps.present(active);
    },
    onMissionStart(): void {
      awaiting = null;
    },
  };
}
