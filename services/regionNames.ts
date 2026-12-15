// Shared node/mission/faction naming from DE's own region table and language
// dictionaries. Used by the arbitration schedule and the world-state parser.

import { normalizeErrorMessage } from "../config/shared/errors";
import { MISSION_TYPE_LABELS, stripMissionNameDecorations } from "../config/shared/missionTypes";
import { NAME_PART_SPLIT, displayCase, titleCase } from "../config/shared/textNormalize";
import { readPepDict, readPepExport, readWfcdNodes } from "./bundledGameData";
import { DEFAULT_GAME_LOCALE, getGameLocale } from "./gameLocale";
import { learnedNodeLabel, rememberNodeLabel } from "./learnedNodeLabels";
import { withScope } from "./logger";

const log = withScope("regionNames");

/** Only Infestation and Orokin differ from the FC_ tail fallback; in game they
 *  read as Infested and Corrupted. The rest are spelled out for the whole set. */
const FACTION_LABELS: Record<string, string> = {
  FC_GRINEER: "Grineer",
  FC_CORPUS: "Corpus",
  FC_INFESTATION: "Infested",
  FC_OROKIN: "Corrupted",
  FC_SENTIENT: "Sentient",
  FC_NARMER: "Narmer",
};

type RegionEntry = {
  name?: unknown;
  systemName?: unknown;
  systemIndex?: unknown;
  missionName?: unknown;
  missionType?: unknown;
  faction?: unknown;
  secondaryFaction?: unknown;
  minEnemyLevel?: unknown;
  maxEnemyLevel?: unknown;
  levelOverride?: unknown;
  darkSectorData?: unknown;
};

export interface RegionTranslation {
  regions: Record<string, RegionEntry>;
  dict: Record<string, string>;
}

let _translation: RegionTranslation | null = null;
const _localeDicts = new Map<string, Record<string, string>>();

/** DE region table plus the English dictionary; loaded once per process. */
export function loadRegionTranslation(): RegionTranslation {
  if (_translation) return _translation;
  try {
    const regions = readPepExport("ExportRegions");
    const dict = readPepDict("en");
    if (regions && dict) {
      _translation = { regions: regions as Record<string, RegionEntry>, dict };
      return _translation;
    }
    log.warn("region data missing from the bundled package");
  } catch (err) {
    log.warn("region data unreadable:", normalizeErrorMessage(err));
  }

  _translation = { regions: {}, dict: {} };
  return _translation;
}

function loadLocaleDict(code: string): Record<string, string> {
  const cached = _localeDicts.get(code);
  if (cached) return cached;

  let dict: Record<string, string> = {};
  try {
    const found = readPepDict(code);
    if (found) dict = found;
    else log.warn(`dict ${code} not shipped, using English`);
  } catch (err) {
    log.warn(`dict ${code} unavailable, using English:`, normalizeErrorMessage(err));
  }

  _localeDicts.set(code, dict);
  return dict;
}

/** Dictionary lookup; a plain (non key) string passes through unchanged. */
export function resolveDict(dict: Record<string, string>, value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  if (!value.startsWith("/")) return value;
  return dict[value] || null;
}

/** Same lookup in the player's game language, with English filling every hole. */
export function localizedDictValue(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  if (!value.startsWith("/")) return value;
  const locale = getGameLocale();
  if (locale !== DEFAULT_GAME_LOCALE) {
    const localized = loadLocaleDict(locale)[value];
    if (localized) return localized;
  }
  return loadRegionTranslation().dict[value] || null;
}

const _reverseDicts = new Map<string, Map<string, string[]>>();
const MISSION_NAME_KEY = /\/MissionName_/;

function dictText(text: string): string {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Game-language text -> the keys that read so; mission names first. */
function reverseDict(code: string): Map<string, string[]> {
  const cached = _reverseDicts.get(code);
  if (cached) return cached;
  const reverse = new Map<string, string[]>();
  for (const [key, value] of Object.entries(loadLocaleDict(code))) {
    if (!value) continue;
    const text = dictText(value);
    const keys = reverse.get(text);
    if (!keys) reverse.set(text, [key]);
    else if (MISSION_NAME_KEY.test(key)) keys.unshift(key);
    else keys.push(key);
  }
  _reverseDicts.set(code, reverse);
  return reverse;
}

/** "ASSASSINAT (FORNAX)" -> "ASSASSINATION (FORNAX)", for nodes DE's region
 *  table leaves out: each part the game-language dictionary knows takes its
 *  English value, a proper name it does not know stays. Null when nothing changed. */
export function englishMissionName(name: string | null): string | null {
  const locale = getGameLocale();
  if (!name || locale === DEFAULT_GAME_LOCALE) return null;
  const reverse = reverseDict(locale);
  const english = loadRegionTranslation().dict;
  let changed = false;
  const out = name.split(NAME_PART_SPLIT).map((part, index) => {
    // Odd indexes are the delimiters the split kept.
    if (index % 2 === 1 || !part.trim()) return part;
    const keys = reverse.get(dictText(part)) ?? [];
    const value = keys.map((key) => english[key]).find(Boolean);
    if (!value || dictText(value) === dictText(part)) return part;
    changed = true;
    return value;
  });
  return changed ? out.join("") : null;
}

/** Nodes the game logs that DE's region table leaves out (hidden mission hosts). */
const UNLISTED_NODE_LABELS: Record<string, string> = {
  // Temporal Archimedea: every mission of the weekly conquest runs on this node.
  SolNode860: "Temporal Archimedea (Höllvania)",
};

let _wfcdNodeLabels: Map<string, string> | null = null;

/** @wfcd/items names some nodes DE's region table lacks, such as the Tau ones. */
function wfcdNodeLabels(): Map<string, string> {
  if (_wfcdNodeLabels) return _wfcdNodeLabels;
  const labels = new Map<string, string>();
  try {
    for (const node of readWfcdNodes()) {
      if (!node?.uniqueName || !node.name) continue;
      const name = displayCase(node.name);
      labels.set(
        node.uniqueName,
        node.systemName ? `${name} (${displayCase(node.systemName)})` : name,
      );
    }
  } catch (err) {
    log.warn("@wfcd/items node data unreadable:", normalizeErrorMessage(err));
  }
  _wfcdNodeLabels = labels;
  return labels;
}

function unlistedNodeLabel(nodeId: string): string | null {
  return UNLISTED_NODE_LABELS[nodeId] ?? wfcdNodeLabels().get(nodeId) ?? null;
}

/** Fornax names its nodes after their mode, and @wfcd/items lists one node per
 *  mode: "Chaos (FORNAX)" run as MT_MAYHEM is its "Mayhem (Fornax)" sibling. */
function missionTypeSiblingLabel(name: string, missionTypeRaw: string | null): string | null {
  const mode = missionTypeRaw ? MISSION_TYPE_LABELS[missionTypeRaw] : undefined;
  const system = /\(([^()]+)\)$/.exec(name)?.[1];
  if (!mode || !system) return null;
  const wanted = `${mode} (${system})`.toLowerCase();
  for (const label of wfcdNodeLabels().values()) {
    if (label.toLowerCase() === wanted) return label;
  }
  return null;
}

/** Learns the label of a node no table lists from the mission the game started
 *  there: the logged name put back in English, else the node of its system named
 *  after its mode. True when a new label was saved. */
export function learnNodeLabel(mission: {
  nodeId: string | null;
  missionName: string | null;
  missionTypeRaw: string | null;
}): boolean {
  const { nodeId } = mission;
  const name = stripMissionNameDecorations(mission.missionName);
  if (!nodeId || !name) return false;
  if (loadRegionTranslation().regions[nodeId] || unlistedNodeLabel(nodeId)) return false;
  const label =
    englishMissionName(name) ?? missionTypeSiblingLabel(name, mission.missionTypeRaw) ?? name;
  return rememberNodeLabel(nodeId, displayCase(label));
}

/** The name of a node DE's region table leaves out: hand-kept, @wfcd/items, or
 *  learned from a mission the game started there. */
export function fallbackNodeLabel(nodeId: string): string | null {
  return unlistedNodeLabel(nodeId) ?? learnedNodeLabel(nodeId);
}

/** "Pacific (Earth)", or the raw id when nothing names the node. */
export function nodeLabel(translation: RegionTranslation, nodeId: string): string {
  if (!nodeId) return "Unknown";
  const region = translation.regions[nodeId];
  if (!region) {
    const fallback = fallbackNodeLabel(nodeId);
    if (fallback) return fallback;
  }
  const nodeName = resolveDict(translation.dict, region?.name) || nodeId;
  const systemName = resolveDict(translation.dict, region?.systemName) || "";
  return systemName ? `${nodeName} (${systemName})` : nodeName;
}

export function missionLabel(
  translation: RegionTranslation,
  region: RegionEntry | undefined,
): string {
  // Per-node mission name from DE's own data (localization dict values are
  // uppercase, e.g. "INFESTED SALVAGE"); truer than a hand-kept MT_ map.
  const resolved = resolveDict(translation.dict, region?.missionName);
  if (resolved) return titleCase(resolved);
  const mt = typeof region?.missionType === "string" ? region.missionType : "";
  if (mt.startsWith("MT_")) return titleCase(mt.slice(3).replace(/_/g, " "));
  return "Unknown";
}

export function factionLabel(faction: unknown): string {
  const fc = typeof faction === "string" ? faction : "";
  if (FACTION_LABELS[fc]) return FACTION_LABELS[fc];
  if (fc.startsWith("FC_")) return titleCase(fc.slice(3).replace(/_/g, " "));
  return "Unknown";
}
