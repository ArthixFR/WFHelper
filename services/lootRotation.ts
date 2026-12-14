// Node -> WFCD mission table, and the payload the loot rotation overlay shows.

import type { DropRow } from "../config/shared/dropTypes";
import { MISSION_TYPE_LABELS } from "../config/shared/missionTypes";
import { displayCase } from "../config/shared/textNormalize";
import { normalizeWfmSlug } from "../config/shared/wfm";
import { missionDropTable, type DropRotation, type MissionDropTable } from "./dropData";
import type {
  EndlessRotationEvent,
  MissionKind,
  MissionReadyEvent,
  NextMilestone,
} from "./endlessRotationParser";

/** WFCD keeps every arbitration's rewards in one table, whatever the node. */
const ARBITRATION_TABLE_PLACE = "Arbitrations";
const MAX_REWARDS_ONE_SECTION = 24;
const MAX_REWARDS_PER_SECTION = 10;
const ROTATIONS: readonly DropRotation[] = ["A", "B", "C"];
/** Round 1 of a disruption pays A for 1-3 conduits and B for all four. */
const DISRUPTION_FIRST_ROUND: readonly DropRotation[] = ["A", "A", "A", "B"];

interface LootRotationReward {
  /** English name: the key for the price lookup and every link. */
  item: string;
  /** The game-language name, when the game language changes it. */
  itemDisplay?: string;
  rarity: string;
  chance: number | null;
  /** WFM slug when the item can be traded, else null. */
  slug: string | null;
  price: number | null;
}

interface LootSection {
  /** null for a mission that pays one reward from a single table. */
  rotation: DropRotation | null;
  rewards: LootRotationReward[];
}

export interface LootRotationPayload {
  /** "start": what the mission can pay; "rotation": a payout just happened. */
  phase: "start" | "rotation";
  /** Display name, "Mot (Void)". */
  node: string;
  /** The WFCD place the rewards came from, null when none matched. */
  place: string | null;
  kind: MissionKind;
  /** English mode name for modes the overlay has no translation for. */
  modeLabel: string | null;
  arbitration: boolean;
  completed: number;
  finished: DropRotation | null;
  next: DropRotation | null;
  nextMilestone: NextMilestone | null;
  /** Disruption: conduits defended in the round just paid. */
  conduits: number | null;
  /** Disruption: the rotation the coming round pays for 1, 2, 3 or 4 conduits. */
  nextByConduits: DropRotation[] | null;
  sections: LootSection[];
}

/** "Mot (Void) - Arbitration" or "Arbitration: Casta (Ceres)" -> "Mot (Void)". */
export function stripMissionNameDecorations(missionName: string | null): string | null {
  if (!missionName) return null;
  const stripped = missionName
    .replace(/^Arbitration:\s*/i, "")
    .replace(/\s+-\s+[^()]+$/, "")
    .trim();
  return stripped || null;
}

/** Places to try, most trusted first. The region label is English; the log's
 *  mission name follows the game language, so it is also tried put back in English. */
export function tableCandidates(
  mission: { arbitration: boolean; missionName: string | null },
  regionLabel: string | null,
  englishName?: (missionName: string) => string | null,
): string[] {
  const out: string[] = [];
  if (mission.arbitration) out.push(ARBITRATION_TABLE_PLACE);
  if (regionLabel) out.push(regionLabel);
  // DE names railjack systems "Venus Proxima"; WFCD files them under the planet,
  // except the Veil, which has no planet.
  const proxima = regionLabel?.replace(/\((?!Veil )(.+?) Proxima\)$/, "($1)");
  if (proxima && proxima !== regionLabel) out.push(proxima);
  const fromName = stripMissionNameDecorations(mission.missionName);
  if (fromName && !out.includes(fromName)) out.push(fromName);
  const english = fromName ? englishName?.(fromName) : null;
  if (english && !out.includes(english)) out.push(english);
  return out;
}

interface PayloadDeps {
  /** "Mot (Void)" for "SolNode409", or null when the id is unknown. */
  regionLabel: (nodeId: string) => string | null;
  /** WFM slug for a tradable item name, else null. */
  tradableSlug: (itemName: string) => string | null;
  /** The game-language name of a drop, or null when it reads the same. */
  localizedItem?: (itemName: string) => string | null;
  /** The logged mission name put back in English, or null when it reads the same. */
  englishMissionName?: (missionName: string) => string | null;
}

function toReward(row: DropRow, deps: PayloadDeps): LootRotationReward {
  const slug = deps.tradableSlug(row.item);
  const display = deps.localizedItem?.(row.item);
  return {
    item: row.item,
    ...(display ? { itemDisplay: display } : {}),
    rarity: row.rarity,
    chance: row.chance,
    slug: slug ? normalizeWfmSlug(slug) : null,
    price: null,
  };
}

function sectionsFor(
  table: MissionDropTable | null,
  rotations: ReadonlyArray<DropRotation | null>,
  deps: PayloadDeps,
): LootSection[] {
  if (!table) return [];
  const unique = [...new Set(rotations)];
  const cap = unique.length > 1 ? MAX_REWARDS_PER_SECTION : MAX_REWARDS_ONE_SECTION;
  return unique
    .map((rotation) => ({
      rotation,
      rows: rotation === null ? table.single : (table.rotations?.[rotation] ?? []),
    }))
    .filter((section) => section.rows.length > 0)
    .map(({ rotation, rows }) => ({
      rotation,
      rewards: rows.slice(0, cap).map((row) => toReward(row, deps)),
    }));
}

function displayName(missionName: string | null): string | null {
  const name = stripMissionNameDecorations(missionName);
  return name ? displayCase(name) : null;
}

interface Resolved {
  node: string;
  place: string | null;
  table: MissionDropTable | null;
}

function resolve(
  mission: { nodeId: string | null; arbitration: boolean; missionName: string | null },
  deps: PayloadDeps,
): Resolved {
  const regionLabel = mission.nodeId ? deps.regionLabel(mission.nodeId) : null;
  const found = missionDropTable(tableCandidates(mission, regionLabel, deps.englishMissionName));
  return {
    node: regionLabel ?? displayName(mission.missionName) ?? mission.nodeId ?? "?",
    place: found?.place ?? null,
    table: found?.table ?? null,
  };
}

function modeLabel(kind: MissionKind, missionTypeRaw: string | null): string | null {
  if (kind !== "other" || !missionTypeRaw) return null;
  return MISSION_TYPE_LABELS[missionTypeRaw] ?? null;
}

/** Mission start: what the node can pay. Null when no table names it (hubs, free
 *  roam, quests), so nothing is shown for those. */
export function buildMissionStartPayload(
  ready: MissionReadyEvent,
  deps: PayloadDeps,
): LootRotationPayload | null {
  const { node, place, table } = resolve(ready, deps);
  if (!table || (table.single.length === 0 && !table.rotations)) return null;
  const base = {
    phase: "start" as const,
    node,
    place,
    kind: ready.kind,
    modeLabel: modeLabel(ready.kind, ready.missionTypeRaw),
    arbitration: ready.arbitration,
    completed: 0,
    finished: null,
    nextMilestone: null,
    conduits: null,
  };
  const hasRotations = !!table.rotations && ROTATIONS.some((r) => table.rotations![r].length > 0);
  if (!hasRotations || (ready.kind === "other" && table.single.length > 0)) {
    return {
      ...base,
      next: null,
      nextByConduits: null,
      sections: sectionsFor(table, [null], deps),
    };
  }
  if (ready.kind === "disruption" && !ready.arbitration) {
    return {
      ...base,
      next: null,
      nextByConduits: [...DISRUPTION_FIRST_ROUND],
      sections: sectionsFor(table, DISRUPTION_FIRST_ROUND, deps),
    };
  }
  // A mode whose payouts are not tracked shows all three rotations.
  const rotations = ready.kind === "other" ? ROTATIONS : (["A"] as const);
  return {
    ...base,
    next: ready.kind === "other" ? null : "A",
    nextByConduits: null,
    sections: sectionsFor(table, rotations, deps),
  };
}

export function buildLootRotationPayload(
  event: EndlessRotationEvent,
  deps: PayloadDeps,
): LootRotationPayload {
  const { node, place, table } = resolve(event, deps);
  const upcoming = event.nextByConduits ?? [event.next];
  return {
    phase: "rotation",
    node,
    place,
    kind: event.kind,
    modeLabel: modeLabel(event.kind, event.missionTypeRaw),
    arbitration: event.arbitration,
    completed: event.completed,
    finished: event.finished,
    next: event.next,
    nextMilestone: event.nextMilestone,
    conduits: event.conduits,
    nextByConduits: event.nextByConduits,
    sections: sectionsFor(table, upcoming, deps),
  };
}

/** Every reward across the sections, for the price pass. */
export function payloadRewards(payload: LootRotationPayload): LootRotationReward[] {
  return payload.sections.flatMap((section) => section.rewards);
}
