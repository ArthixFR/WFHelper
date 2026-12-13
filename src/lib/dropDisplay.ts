/** Shared rendering of a drop row's rarity and chance, so the Wiki table, the
 *  enemy panel and the acquisition list stay in one vocabulary. */

import type { DropRow } from "../../config/shared/dropTypes.js";
import type { MessageKey, Translator } from "./i18n.js";

const RARITY_COLOUR: Record<string, string> = {
  Common: "var(--rarity-common)",
  Uncommon: "var(--rarity-uncommon)",
  Rare: "var(--rarity-rare)",
  // Only relic and bounty tables spell this one, and it shares the rare colour.
  Legendary: "var(--rarity-rare)",
};

/** Muted for anything the drop tables spell in a way this list does not know. */
export function dropRarityColour(rarity: string): string {
  return RARITY_COLOUR[rarity] ?? "var(--text-muted)";
}

const RARITY_KEYS: Record<string, MessageKey> = {
  Common: "overlay.reward.rarity.common",
  Uncommon: "overlay.reward.rarity.uncommon",
  Rare: "overlay.reward.rarity.rare",
  Legendary: "wiki.rarity.legendary",
};

/** The rarity in the reader's language; an unknown spelling shows as it came. */
export function dropRarityLabel(rarity: string, t: Translator): string {
  const key = RARITY_KEYS[rarity];
  return key ? t(key) : rarity;
}

/** The item in the game language (from main), English when DE has no name for it. */
export function dropItemLabel(row: Pick<DropRow, "item" | "itemDisplay">): string {
  return row.itemDisplay || row.item;
}

// Main translates the names in a place from DE's dictionaries; the wording DE
// has no entry for ("Level 5 - 15 ... Bounty, Rotation A (Stage 1)") is the
// drop table's own English, translated here from the app catalogue.
const BOUNTY = /^Level\s+(\d+)\s*-\s*(\d+)\s+(.+?) Bounty(?=,|\s\(|$)/i;
const LEVEL_RANGE = /\bLevel\s+(\d+)\s*-\s*(\d+)/gi;
const ROTATION = /\bRotation ([A-Z])\b/g;
const STAGE_OF = /\bStage (\d+) of (\d+)\b/gi;
const FINAL_STAGE = /\bFinal Stage\b/gi;
const STAGE = /\bStage (\d+)\b/gi;
const AND = /, and /g;

/** The place in the reader's language, built on main's game-language names. */
export function dropPlaceLabel(
  row: Pick<DropRow, "place" | "placeDisplay" | "kind">,
  t: Translator,
): string {
  const text = row.placeDisplay || row.place;
  if (row.kind === "sortie" && text === "Sortie") return t("dailies.task.sortie");
  return text
    .replace(
      BOUNTY,
      (_match, min: string, max: string, place: string) =>
        `${t("wiki.place.bounty", { place })}, ${t("dailies.levelRange", { min, max })}`,
    )
    .replace(LEVEL_RANGE, (_match, min: string, max: string) =>
      t("dailies.levelRange", { min, max }),
    )
    .replace(ROTATION, (_match, rotation: string) => t("wiki.place.rotation", { rotation }))
    .replace(STAGE_OF, (_match, stage: string, total: string) =>
      t("wiki.place.stageOf", { stage, total }),
    )
    .replace(FINAL_STAGE, () => t("wiki.place.finalStage"))
    .replace(STAGE, (_match, stage: string) => t("wiki.place.stage", { stage }))
    .replace(AND, () => `, ${t("wiki.place.and")} `);
}

/** Drop chances carry up to two decimals upstream; trailing zeroes are dropped. */
export function formatDropChance(chance: number | null): string {
  if (chance === null || !Number.isFinite(chance)) return "";
  return `${Math.round(chance * 100) / 100}%`;
}
