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

interface DamageCapRow {
  hit: DamageCapHit;
  /** Where it happened; null for a group spread over several missions. */
  mission: string | null;
  /** Hits this row stands for: above 1 for a group of "≥" hits. */
  count: number;
  /** Missions the row covers, when it lists them. */
  missions: number;
}

/** Hits without a real amount all read "≥ 2.1B", so they fold into one row per
 *  source (and teammate); exact hits stay one row each, strongest first. */
export function groupDamageCapRows(
  rows: ReadonlyArray<{ hit: DamageCapHit; mission?: string }>,
): DamageCapRow[] {
  const exact: DamageCapRow[] = [];
  const groups = new Map<string, DamageCapRow & { names: Set<string> }>();
  for (const { hit, mission } of rows) {
    if (hit.exact) {
      exact.push({ hit, mission: mission ?? null, count: 1, missions: mission ? 1 : 0 });
      continue;
    }
    const key = `${hit.sourceLabel}\u0000${hit.mine === false ? (hit.player ?? "") : ""}`;
    const group = groups.get(key);
    const times = hit.times ?? 1;
    if (group) {
      group.count += times;
      if (mission) group.names.add(mission);
    } else {
      groups.set(key, {
        hit,
        mission: null,
        count: times,
        missions: 0,
        names: new Set(mission ? [mission] : []),
      });
    }
  }
  const grouped = [...groups.values()]
    .map(({ names, ...row }) => ({
      ...row,
      mission: names.size === 1 ? [...names][0]! : null,
      missions: names.size,
    }))
    .sort((a, b) => b.count - a.count);
  return [...exact.sort((a, b) => b.hit.base - a.hit.base), ...grouped];
}
