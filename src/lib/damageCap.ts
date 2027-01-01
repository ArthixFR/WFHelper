import { DAMAGE_CAP } from "../../config/shared/damageCapTypes.js";
import type { MessageKey } from "./i18n.js";
import type { DamageCapHit, DamageCapMission, MissionRewardSummaryView } from "../types/ipc.js";

/** Both records stamp the same end-of-mission line, a few seconds apart at most. */
const END_MATCH_MS = 2 * 60_000;

// Same mapping as the overlay: the game's DT_ names to the element labels.
const DAMAGE_TYPE_KEYS: Record<string, MessageKey> = {
  impact: "pt.element.impact",
  puncture: "pt.element.puncture",
  slash: "pt.element.slash",
  freeze: "pt.element.cold",
  fire: "pt.element.heat",
  poison: "pt.element.toxin",
  electricity: "pt.element.electric",
  gas: "pt.element.gas",
  viral: "pt.element.viral",
  magnetic: "pt.element.magnetic",
  radiation: "pt.element.radiation",
  corrosive: "pt.element.corrosive",
  explosion: "pt.element.blast",
};

function formatDamage(value: number, locale: string): string {
  return value.toLocaleString(locale, {
    notation: "compact",
    maximumFractionDigits: value >= 1e12 ? 2 : 1,
  });
}

/** A hit the log only shows went past the cap reads "≥ 2.1B". */
export function formatHitDamage(value: number, exact: boolean, locale: string): string {
  const text = formatDamage(value, locale);
  return !exact || value <= DAMAGE_CAP ? `≥ ${text}` : text;
}

/** "×160": how many times the cap the hit would have done; "" at or under it. */
export function capMultiple(value: number, locale: string): string {
  if (value <= DAMAGE_CAP) return "";
  const ratio = value / DAMAGE_CAP;
  return `×${ratio.toLocaleString(locale, { maximumFractionDigits: ratio >= 10 ? 0 : 1 })}`;
}

export function damageTypeLabel(key: string | null, t: (key: MessageKey) => string): string {
  if (!key) return "";
  const i18nKey = DAMAGE_TYPE_KEYS[key];
  return i18nKey ? t(i18nKey) : key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, " ");
}

/** Pairs each ended mission with capped hits to the recorded mission whose end is
 *  closest, within a couple of minutes; keyed by the recorded mission's id. */
export function matchDamageCapMissions(
  summaries: readonly MissionRewardSummaryView[],
  missions: readonly DamageCapMission[],
): Map<string, DamageCapMission[]> {
  const matched = new Map<string, DamageCapMission[]>();
  for (const mission of missions) {
    if (mission.endedAt === null) continue;
    let best: MissionRewardSummaryView | null = null;
    let bestGap = END_MATCH_MS;
    for (const summary of summaries) {
      const gap = Math.abs(summary.endedAt - mission.endedAt);
      if (gap <= bestGap) {
        best = summary;
        bestGap = gap;
      }
    }
    if (best) matched.set(best.id, [...(matched.get(best.id) ?? []), mission]);
  }
  return matched;
}

/** What one weapon did, or a warframe or a companion. */
export interface DamageCapWeapon {
  key: string;
  sourceLabel: string;
  sourceType: string | null;
  /** The teammate who dealt the hits; null for the player's own. */
  player: string | null;
  /** The friend whose app sent some of a teammate's hits. */
  sharedBy: string | null;
  /** Every hit, with an amount or not. */
  count: number;
  best: DamageCapHit;
  /** Hits with a real amount, strongest first. */
  exact: Array<{ hit: DamageCapHit; mission: string | null }>;
  /** Hits that all read "≥ 2.1B", and the missions they come from. */
  past: { hit: DamageCapHit; count: number; missions: string[] } | null;
}

/** One entry per weapon and teammate, the one with the most hits first. */
export function groupDamageCapWeapons(
  rows: ReadonlyArray<{ hit: DamageCapHit; mission?: string }>,
): DamageCapWeapon[] {
  const weapons = new Map<string, DamageCapWeapon>();
  for (const { hit, mission } of rows) {
    const player = hit.mine === false ? hit.player : null;
    const key = `${hit.sourceLabel}\u0000${player ?? ""}`;
    let weapon = weapons.get(key);
    if (!weapon) {
      const { sourceLabel, sourceType } = hit;
      weapon = {
        key,
        sourceLabel,
        sourceType,
        player,
        sharedBy: null,
        count: 0,
        best: hit,
        exact: [],
        past: null,
      };
      weapons.set(key, weapon);
    }
    const times = hit.times ?? 1;
    weapon.count += times;
    if (hit.base > weapon.best.base) weapon.best = hit;
    if (player) weapon.sharedBy ??= hit.sharedBy ?? null;
    if (hit.exact) {
      weapon.exact.push({ hit, mission: mission ?? null });
      continue;
    }
    weapon.past ??= { hit, count: 0, missions: [] };
    weapon.past.count += times;
    if (mission && !weapon.past.missions.includes(mission)) weapon.past.missions.push(mission);
  }
  for (const weapon of weapons.values()) weapon.exact.sort((a, b) => b.hit.base - a.hit.base);
  return [...weapons.values()].sort((a, b) => b.count - a.count || b.best.base - a.best.base);
}
