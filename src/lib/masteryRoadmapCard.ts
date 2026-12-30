import { isInfestedMechPart } from "../../config/shared/componentNames.js";
import { itemLabel } from "./itemLabel.js";
import {
  componentPartState,
  missingMasteryComponents,
  ownedComponentUnits,
  requiredComponentUnits,
  type MasteryRoadmapRecommendation,
} from "./masteryRoadmap.js";
import type { MessageKey } from "./i18n.js";
import type { ComponentInfo, ItemDbEntry } from "../types/inventory.js";

export type RoadmapOwnership = "owned" | "foundry" | "missing";
export type RoadmapPartStatus = "owned" | "building" | "blueprint" | "missing";

export interface RoadmapPart {
  component: ComponentInfo;
  /** Its name without the set it belongs to, with the quantity when several are needed. */
  label: string;
  status: RoadmapPartStatus;
  /** Share of the needed units already held, for a part needed more than once. */
  heldShare: number;
}

type RoadmapProgress =
  | { kind: "level"; rank: number; maxRank: number; bankedRank: number }
  | { kind: "build"; share: number | null; endDate: Date | null; ready: boolean }
  | { kind: "parts"; parts: RoadmapPart[]; owned: number; total: number };

export interface RoadmapText {
  key: MessageKey;
  params?: Record<string, string | number>;
}

export interface RoadmapCard {
  ownership: RoadmapOwnership;
  todo: RoadmapText;
  progress: RoadmapProgress | null;
  notes: RoadmapText[];
  /** Mastery rank the account still has to reach before it can use the item. */
  rankLocked: boolean;
}

interface CardContext {
  currentRank: number | null;
  itemDb: Record<string, ItemDbEntry>;
  nowMs: number;
}

const RANKS_PER_FORMA = 2;
// The track fills from the left, so what is done comes before what is left.
const TRACK_ORDER: Record<RoadmapPartStatus, number> = {
  owned: 0,
  building: 1,
  blueprint: 2,
  missing: 3,
};

/** Warframe and Archwing parts drop and trade as a blueprint that still has to be
 *  crafted; Prime weapon parts arrive ready to use and carry no recipe. */
export function arrivesAsBlueprint(
  component: Pick<ComponentInfo, "name" | "uniqueName">,
  itemDb: Record<string, ItemDbEntry>,
): boolean {
  const entry = component.uniqueName ? itemDb[component.uniqueName] : undefined;
  if (!entry) return /\bblueprint$/i.test(component.name.trim());
  if (entry.buildsProduct !== undefined) return true;
  if (component.uniqueName && isInfestedMechPart(component.uniqueName)) return false;
  return entry.isBuildComponent === true && entry.recipe !== undefined;
}

function partStatus(component: ComponentInfo): RoadmapPartStatus {
  const state = componentPartState(component);
  if (state !== "missing") return state;
  return missingMasteryComponents([component]).length === 0 ? "building" : "missing";
}

/** The highest rank whose mastery is already credited. A Forma or a sale resets the
 *  item's own rank without taking that credit back. */
function bankedRank(item: MasteryRoadmapRecommendation): number {
  const banked = item.masteryXp ?? 0;
  const full = banked + item.masteryXpRemaining;
  return full > 0 ? Math.round((banked / full) * item.maxRank) : 0;
}

/** Game data prefixes a part with its set ("Mesa Prime - Chassis"), which the card
 *  title already says. */
function partLabel(item: MasteryRoadmapRecommendation, component: ComponentInfo): string {
  const parent = itemLabel(item);
  if (/^blueprint$/i.test(component.name.trim())) return parent;
  const label = itemLabel(component);
  const short = label.startsWith(parent)
    ? label.slice(parent.length).replace(/^[\s:-]+/, "")
    : label;
  const needed = requiredComponentUnits(component);
  const quantity =
    needed > 1 ? ` ${Math.min(needed, ownedComponentUnits(component))}/${needed}` : "";
  return `${short || label}${quantity}`;
}

function counted(
  count: number,
  one: MessageKey,
  many: MessageKey,
  extra: Record<string, string | number> = {},
): RoadmapText {
  return { key: count === 1 ? one : many, params: { count, ...extra } };
}

function levelTodo(item: MasteryRoadmapRecommendation): RoadmapText {
  const cap = item.rankCap ?? item.maxRank;
  if (cap < item.maxRank && item.rank >= cap) {
    return { key: "mastery.roadmap.todoPolarize", params: { maxRank: item.maxRank } };
  }
  return { key: "mastery.roadmap.todoLevel", params: { rank: item.rank, target: cap } };
}

function foundryPartsTodo(parts: RoadmapPart[]): RoadmapText {
  const building = parts.filter((part) => part.status === "building");
  const ready = building.filter((part) => part.component.buildReady === true).length;
  return ready > 0
    ? counted(ready, "mastery.roadmap.todoClaimPart", "mastery.roadmap.todoClaimParts")
    : counted(building.length, "mastery.roadmap.todoWaitPart", "mastery.roadmap.todoWaitParts");
}

function buysWholeSet(item: MasteryRoadmapRecommendation): boolean {
  return (
    item.access === "platinum" && item.platinum != null && item.estimatedCost === item.platinum
  );
}

function acquireTodo(
  item: MasteryRoadmapRecommendation,
  itemDb: Record<string, ItemDbEntry>,
): RoadmapText {
  if (item.components.length === 0) return { key: "mastery.roadmap.todoBuyItem" };
  if (buysWholeSet(item)) return { key: "mastery.roadmap.todoBuySet" };

  const missing = missingMasteryComponents(item.components);
  const count = missing.reduce((sum, entry) => sum + entry.count, 0);
  const blueprints = missing.every((entry) => arrivesAsBlueprint(entry.component, itemDb));
  if (item.access === "relics") {
    return blueprints
      ? counted(count, "mastery.roadmap.todoRelicBlueprint", "mastery.roadmap.todoRelicBlueprints")
      : counted(count, "mastery.roadmap.todoRelicPart", "mastery.roadmap.todoRelicParts");
  }
  return blueprints
    ? counted(count, "mastery.roadmap.todoBuyBlueprint", "mastery.roadmap.todoBuyBlueprints")
    : counted(count, "mastery.roadmap.todoBuyPart", "mastery.roadmap.todoBuyParts");
}

function todoFor(
  item: MasteryRoadmapRecommendation,
  parts: RoadmapPart[],
  ready: boolean,
  rankLocked: boolean,
  itemDb: Record<string, ItemDbEntry>,
): RoadmapText {
  switch (item.access) {
    case "owned":
      return levelTodo(item);
    case "gild":
      return { key: "mastery.roadmap.todoGild", params: { maxRank: item.maxRank } };
    case "claimable":
    case "building":
      return ready
        ? { key: "mastery.roadmap.todoClaim", params: { maxRank: item.maxRank } }
        : { key: "mastery.roadmap.todoWait" };
    case "buildable":
      return { key: "mastery.roadmap.todoBuild" };
    case "foundryParts":
      return foundryPartsTodo(parts);
    case "craftParts":
      return counted(
        parts.filter((part) => part.status === "blueprint").length,
        "mastery.roadmap.todoCraftPart",
        "mastery.roadmap.todoCraftParts",
      );
    case "marketBlueprint":
      return rankLocked
        ? { key: "mastery.roadmap.todoRankThenMarket", params: { rank: item.masteryReq } }
        : { key: "mastery.roadmap.todoMarket" };
    default:
      return acquireTodo(item, itemDb);
  }
}

function partNotes(parts: RoadmapPart[], itemDb: Record<string, ItemDbEntry>): RoadmapText[] {
  const notes: RoadmapText[] = [];
  const list = (key: MessageKey, selected: RoadmapPart[]): void => {
    if (selected.length === 0) return;
    notes.push({ key, params: { names: selected.map((part) => part.label).join(", ") } });
  };

  const missing = parts.filter((part) => part.status === "missing");
  list(
    "mastery.roadmap.noteNeedParts",
    missing.filter((part) => !arrivesAsBlueprint(part.component, itemDb)),
  );
  list(
    "mastery.roadmap.noteNeedBlueprints",
    missing.filter((part) => arrivesAsBlueprint(part.component, itemDb)),
  );
  list(
    "mastery.roadmap.noteToCraft",
    parts.filter((part) => part.status === "blueprint"),
  );
  list(
    "mastery.roadmap.noteInFoundry",
    parts.filter((part) => part.status === "building"),
  );
  return notes;
}

function rankNotes(item: MasteryRoadmapRecommendation, banked: number): RoadmapText[] {
  if (item.access === "gild") return [{ key: "mastery.roadmap.noteGild" }];
  const notes: RoadmapText[] = [];
  const shownRank = item.access === "owned" ? item.rank : 0;
  if (banked > shownRank) {
    notes.push({ key: "mastery.roadmap.noteBanked", params: { rank: banked } });
  }
  if (item.access === "owned" && item.rankCap !== undefined && item.rankCap < item.maxRank) {
    notes.push(
      counted(
        Math.ceil((item.maxRank - item.rankCap) / RANKS_PER_FORMA),
        "mastery.roadmap.noteForma",
        "mastery.roadmap.noteFormas",
        { maxRank: item.maxRank },
      ),
    );
  }
  return notes;
}

function buildShare(
  item: MasteryRoadmapRecommendation,
  ready: boolean,
  { itemDb, nowMs }: CardContext,
): number | null {
  if (ready) return 1;
  const seconds = item.uniqueName ? itemDb[item.uniqueName]?.recipe?.buildTime : undefined;
  if (!seconds || !item.foundryEndDate) return null;
  const left = item.foundryEndDate.getTime() - nowMs;
  return Math.max(0, Math.min(1, 1 - left / (seconds * 1000)));
}

function ownershipOf(access: MasteryRoadmapRecommendation["access"]): RoadmapOwnership {
  if (access === "owned" || access === "gild") return "owned";
  return access === "claimable" || access === "building" ? "foundry" : "missing";
}

/** What a roadmap card says, in reading order: whether you have the item, the next
 *  thing to do, and how far along it is. */
export function describeRoadmapCard(
  item: MasteryRoadmapRecommendation,
  context: CardContext,
): RoadmapCard {
  const ownership = ownershipOf(item.access);
  const rankLocked =
    ownership !== "owned" && context.currentRank !== null && item.masteryReq > context.currentRank;
  const ready =
    item.access === "claimable" ||
    (item.foundryEndDate != null && item.foundryEndDate.getTime() <= context.nowMs);
  const parts = item.components.map(
    (component): RoadmapPart => ({
      component,
      label: partLabel(item, component),
      status: partStatus(component),
      heldShare: Math.min(1, ownedComponentUnits(component) / requiredComponentUnits(component)),
    }),
  );
  const banked = bankedRank(item);

  let progress: RoadmapProgress | null = null;
  if (ownership === "owned") {
    progress = {
      kind: "level",
      rank: item.rank,
      maxRank: item.maxRank,
      bankedRank: Math.max(item.rank, banked),
    };
  } else if (ownership === "foundry") {
    // The build already spent its parts, so counting them again would read 0 owned.
    progress = {
      kind: "build",
      share: buildShare(item, ready, context),
      endDate: item.foundryEndDate ?? null,
      ready,
    };
  } else if (parts.length > 0) {
    progress = {
      kind: "parts",
      parts: [...parts].sort(
        (a, b) => TRACK_ORDER[a.status] - TRACK_ORDER[b.status] || b.heldShare - a.heldShare,
      ),
      owned: parts.filter((part) => part.status === "owned").length,
      total: parts.length,
    };
  }

  const notes: RoadmapText[] = [];
  if (rankLocked) {
    notes.push({
      key: "mastery.roadmap.mrLockedTitle",
      params: { rank: item.masteryReq, current: context.currentRank ?? 0 },
    });
  }
  if (ownership === "missing" && !buysWholeSet(item)) {
    // The Market line already names the blueprint as the one thing left to get.
    const listed =
      item.access === "marketBlueprint" ? parts.filter((part) => part.status !== "missing") : parts;
    notes.push(...partNotes(listed, context.itemDb));
  }
  notes.push(...rankNotes(item, banked));

  return {
    ownership,
    todo: todoFor(item, parts, ready, rankLocked, context.itemDb),
    progress,
    notes,
    rankLocked,
  };
}

/** Splits a translated line on its `*emphasis*` marks. */
export function splitEmphasis(text: string): Array<{ text: string; strong: boolean }> {
  return text
    .split("*")
    .map((part, index) => ({ text: part, strong: index % 2 === 1 }))
    .filter((part) => part.text !== "");
}
