import type { ISyndicate } from "warframe-public-export-plus";
import { fallbackNameFromUniqueName } from "../config/shared/displayName";
import { normalizeErrorMessage } from "../config/shared/errors";
import { asRecord } from "../config/shared/objectValidation";
import type { SyndicateMeta } from "../config/shared/syndicateTypes";
import type {
  SyndicateOffering,
  SyndicateOfferingCategory,
  SyndicateTradeIn,
  SyndicateVendor,
  SyndicateWikiData,
  SyndicateWikiEntry,
  SyndicateWikiKind,
  SyndicateWikiRank,
} from "../config/shared/syndicateWikiTypes";
import { withCommunitySyndicates } from "../src/data/syndicateCommunity";
import generated from "../src/data/syndicateRanks.json";
import { readPepExport } from "./bundledGameData";
import { getGameLocale } from "./gameLocale";
import {
  getItemDatabaseGeneration,
  localizedNameFields,
  lookupItem,
  toIconMirrorUrl,
} from "./itemDatabase";
import { packIconSource } from "./itemIconFallbacks";
import { withScope } from "./logger";
import { localizedDictValue } from "./regionNames";

const log = withScope("syndicateWiki");
const cache = new Map<string, SyndicateWikiData>();
let cachedGeneration: number | null = null;

const borrowedIcons = new Map([
  // The pack grants exactly one Sentinel weapon Riven and has no art of its own.
  [
    "/Lotus/Types/BoosterPacks/SingleSentinelRandomArtifact",
    "/Lotus/Upgrades/Mods/Randomized/RawSentinelWeaponRandomMod",
  ],
  [
    "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpBlueprint",
    "/Lotus/Weapons/Sentients/OperatorAmplifiers/SentTrainingAmplifier/OperatorTrainingAmpWeapon",
  ],
]);

interface Source {
  tag: string;
  kind: SyndicateWikiKind;
  wikiPage: string;
  dailyField?: string;
  meta?: SyndicateMeta;
  community?: boolean;
}

const planner = generated.syndicates as SyndicateMeta[];
const sources: Source[] = withCommunitySyndicates(planner).map((meta, index) => ({
  tag: meta.tag,
  kind: meta.kind === "normal" ? "aligned" : meta.kind,
  wikiPage: meta.wikiPage,
  meta,
  community: index >= planner.length,
}));
const groups: SyndicateWikiKind[] = ["aligned", "openWorld", "other", "rankless", "milestone"];
sources.push(
  {
    tag: "LibrarySyndicate",
    kind: "rankless",
    wikiPage: "Cephalon Simaris",
    dailyField: "DailyAffiliationLibrary",
  },
  { tag: "KahlSyndicate", kind: "milestone", wikiPage: "Kahl's Garrison" },
  { tag: "NightcapJournalSyndicate", kind: "milestone", wikiPage: "Nightcap" },
);
sources.sort((a, b) => groups.indexOf(a.kind) - groups.indexOf(b.kind));

function categoryFor(category: string | undefined, path: string): SyndicateOfferingCategory {
  if (category === "Recipe" || path.endsWith("Blueprint")) return "blueprints";
  if (category === "Cosmetic" || /\/(ShipDecos|Skins|Titles)\/|SyndicateArmorPack/.test(path))
    return "cosmetics";
  if (category === "Mod") return "mods";
  if (category === "Weapon") return "weapons";
  if (category === "Resource") return "resources";
  return "other";
}

function readTable(name: string) {
  try {
    const rows = readPepExport(name);
    if (rows) return rows;
    log.warn(name, "missing");
  } catch (err) {
    log.warn(name, "unreadable:", normalizeErrorMessage(err));
  }
  return {};
}

function packName(itemType: string, storeItem: string) {
  // Some packs have a localized store label but no inventory entry.
  if (itemType.includes("/BoosterPacks/"))
    return localizedDictValue(asRecord(readTable("ExportBoosterPacks")[itemType])?.name);
  if (itemType.includes("/Packages/"))
    return localizedDictValue(asRecord(readTable("ExportBundles")[storeItem])?.name);
  return null;
}

function resolveItem(path: string) {
  const itemType = path.replace("/StoreItems/", "/");
  // Some items are indexed by their original store path.
  const base = lookupItem(itemType);
  const item = base ?? lookupItem(path);
  const name = item
    ? localizedNameFields(base ? itemType : path, item.name).displayName || item.name
    : packName(itemType, path);
  const packIcon = item ? null : toIconMirrorUrl(packIconSource(path) ?? packIconSource(itemType));
  const donor = borrowedIcons.get(itemType);
  return {
    itemType,
    name: name || fallbackNameFromUniqueName(itemType),
    iconUrl: item?.imageUrl ?? packIcon ?? (donor ? (lookupItem(donor)?.imageUrl ?? null) : null),
    category: categoryFor(item?.category, itemType),
  };
}

function colour(value?: string) {
  return value && /^0x00[\da-f]{6}$/i.test(value) ? "#" + value.slice(4).toLowerCase() : null;
}

function buildEntry(
  { tag, kind, meta, wikiPage, dailyField, community = false }: Source,
  row?: ISyndicate,
): SyndicateWikiEntry {
  const milestone = kind === "milestone";
  const titles: readonly Omit<NonNullable<ISyndicate["titles"]>[number], "sacrifice">[] =
    row?.titles ?? meta?.titles ?? [];
  return {
    tag,
    kind,
    wikiPage,
    community,
    name: localizedDictValue(row?.name) ?? meta?.name ?? wikiPage,
    description: localizedDictValue(row?.description),
    colour: colour(row?.colour?.value),
    backgroundColour: colour(row?.backgroundColour?.value),
    iconPath: row?.icon ?? null,
    dailyBin: row?.dailyLimitBin?.replace(/^STANDING_LIMIT_BIN_/, "") || null,
    // The inventory has a Kahl pool, but both milestone ladders advance without standing.
    dailyField: milestone ? null : (dailyField ?? meta?.dailyField ?? null),
    ranks: titles
      .map<SyndicateWikiRank>((t) => ({
        level: t.level,
        title:
          localizedDictValue(t.name) ??
          meta?.titles.find((r) => r.level === t.level)?.name ??
          String(t.level),
        minStanding: milestone ? null : t.minStanding,
        maxStanding: milestone ? null : t.maxStanding,
        perks: localizedDictValue(t.description),
        sigilUrl: t.icon ? "https://browse.wf" + t.icon : null,
      }))
      .sort((a, b) => a.level - b.level),
    tradeIns: (row?.medallions ?? []).map<SyndicateTradeIn>(({ itemType, standing }) => {
      const { name, iconUrl } = resolveItem(itemType);
      return { itemType, name, iconUrl, standing };
    }),
    tradeInsCappedByDailyLimit: row?.medallionsCappedByDailyLimit ?? false,
    offerings: (row?.favours ?? []).map<SyndicateOffering>(
      ({ storeItem, standingCost, creditsCost, requiredLevel }) => ({
        storeItem,
        ...resolveItem(storeItem),
        standingCost,
        creditsCost,
        requiredRank: requiredLevel || null,
      }),
    ),
  };
}

export function getSyndicateWiki(): SyndicateWikiData {
  const generation = getItemDatabaseGeneration();
  if (generation !== cachedGeneration) {
    cache.clear();
    cachedGeneration = generation;
  }
  const locale = getGameLocale();
  const cached = cache.get(locale);
  if (cached) return cached;
  const table = readTable("ExportSyndicates") as Record<string, ISyndicate>;
  const syndicates: SyndicateWikiEntry[] = [];
  for (const source of sources) {
    try {
      syndicates.push(buildEntry(source, table[source.tag]));
    } catch (err) {
      log.warn(source.tag, normalizeErrorMessage(err));
    }
  }
  const vendors: SyndicateVendor[] = [];
  const data = { locale, syndicates, vendors };
  if (generation !== null) cache.set(locale, data);
  return data;
}
