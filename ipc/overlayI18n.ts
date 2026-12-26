import de from "../src/i18n/de.json";
import en from "../src/i18n/en.json";
import fr from "../src/i18n/fr.json";
import zh from "../src/i18n/zh.json";

type MessageKey = keyof typeof en;
type Dictionary = Partial<Record<MessageKey, string>>;

// The overlays are plain HTML windows with no access to the renderer's i18n
// store, so main resolves their text and pushes the finished strings over IPC.
const OVERLAY_MESSAGE_KEYS = [
  "relics.quality.intact",
  "relics.quality.exceptional",
  "relics.quality.flawless",
  "relics.quality.radiant",
  "arbi.vitus.actual",
  "arbi.metric.expectedVitusPerMin",
  "arbi.metric.enemiesPerMin",
  "arbi.kpi.killsPerDrone",
  "arbi.kpi.avgInterval",
  "relics.squadLabel",
  "common.unknown",
  "arbi.end.aborted",
  "arbi.end.mission-end",
  "arbi.tier.label",

  "market.ownedCount",
  "arbi.type.defense",
  "arbi.type.interception",
  "arbi.type.disruption",
  "common.arbitrationSummary",
  "common.close",
  "common.dismiss",
  "common.ducats",
  "common.mastered",
  "common.notMastered",
  "common.platinum",
  "common.unvaulted",
  "common.vaulted",
  "overlay.arbi.complete",
  "overlay.arbi.details",
  "overlay.arbi.droneKills",
  "overlay.arbi.droneSpawns",
  "overlay.arbi.enemiesPerDrone",
  "overlay.arbi.enemySpawns",
  "overlay.arbi.expectedVitus",
  "overlay.arbi.live",
  "overlay.arbi.missionFallback",
  "overlay.arbi.rotations",
  "overlay.arbi.saturation",
  "overlay.arbi.totalKills",
  "overlay.arbi.unknownNode",
  "overlay.loot.atExcavator",
  "overlay.loot.atMinute",
  "overlay.loot.atRound",
  "overlay.loot.atWave",
  "overlay.loot.conduits",
  "overlay.loot.missionReward",
  "overlay.loot.roundByConduits",
  "overlay.loot.nextRotation",
  "overlay.loot.noTable",
  "overlay.loot.rotationDone",
  "overlay.loot.roundDone",
  "overlay.loot.title",
  "overlay.loot.type.excavation",
  "overlay.loot.type.survival",
  "overlay.damageCap.title",
  "overlay.damageCap.count",
  "overlay.damageCap.record",
  "overlay.damageCap.partial",
  "overlay.damageCap.inexact",
  "wiki.place.rotation",
  "overlay.hint.dragToMove",
  "overlay.hint.editReward",
  "overlay.hint.interact",
  "overlay.hint.interactPanel",
  "overlay.hint.interactViaSettings",
  "overlay.hint.rightClickDrag",
  "overlay.hint.settingsThenDrag",
  "overlay.hint.unlockThenDrag",
  "overlay.planner.eraUnknown",
  "overlay.planner.expectedDucats",
  "overlay.planner.expectedPlatinum",
  "overlay.planner.expectedProfits",
  "overlay.planner.noRecommendations",
  "overlay.planner.scanning",
  "overlay.reward.bestLabel",
  "overlay.reward.captureUnavailable",
  "overlay.reward.detecting",
  "overlay.reward.inFoundry",
  "overlay.reward.noPricedRewards",
  "overlay.reward.ocrFailed",
  "overlay.reward.ocrFailedShort",
  "overlay.reward.ocrUnavailable",
  "overlay.reward.ownedParts",
  "overlay.reward.partFallback",
  "overlay.reward.partInFoundry",
  "overlay.reward.partIsReward",
  "overlay.reward.rarity.common",
  "overlay.reward.rarity.rare",
  "overlay.reward.rarity.uncommon",
  "overlay.reward.scanning",
  "overlay.reward.setParts",
  "overlay.reward.setPrice",
  "overlay.reward.slot",
  "overlay.riven.bestNegatives",
  "overlay.riven.bestPositives",
  "overlay.riven.current",
  "overlay.riven.markLocked",
  "overlay.riven.markSplice",
  "overlay.riven.markToLock",
  "overlay.riven.markWanted",
  "overlay.riven.matchPercent",
  "overlay.riven.newRoll",
  "overlay.riven.planLayoutOk",
  "overlay.riven.planLayoutWrong",
  "overlay.riven.planLock",
  "overlay.riven.planMatched",
  "overlay.riven.planGoal",
  "overlay.riven.planGoal.final",
  "overlay.riven.planGoal.layout",
  "overlay.riven.planGoal.lock",
  "overlay.riven.planGoal.splice",
  "overlay.riven.planSplice",
  "overlay.riven.planTarget",
  "overlay.riven.planThen",
  "overlay.riven.readFailed",
  "overlay.riven.rescan",
  "overlay.riven.rescanRoll",
  "overlay.riven.rescanning",
  "overlay.riven.roll",
  "overlay.riven.rollReadFailed",
  "overlay.riven.rolls",
  "overlay.riven.scanning",
  "overlay.riven.scanningCurrent",
  "overlay.riven.scanningRoll",
  "overlay.riven.textTooSmall",
  "overlay.riven.toggleRanges",
  "overlay.riven.waitingForRoll",
  "overlay.riven.waitingForScan",
  "overlay.riven.weaponMissing",
  "overlay.trade.closingFailed",
  "overlay.trade.listingClosed",
  "overlay.trade.noListingMatched",
  "overlay.trade.repAlready",
  "overlay.trade.repFailed",
  "overlay.trade.repNotFound",
  "overlay.trade.repOffer",
  "overlay.trade.repSent",
  "overlay.trade.repUnconfirmed",
  "overlay.trade.tradeFinished",
  "overlay.trade.unknownItem",
  "overlay.window.trade",
  "pt.element.impact",
  "pt.element.puncture",
  "pt.element.slash",
  "pt.element.cold",
  "pt.element.heat",
  "pt.element.toxin",
  "pt.element.electric",
  "pt.element.gas",
  "pt.element.viral",
  "pt.element.magnetic",
  "pt.element.radiation",
  "pt.element.corrosive",
  "pt.element.blast",
  "rivens.stat.criticalChance",
  "rivens.stat.criticalDamage",
  "rivens.stat.slideCritChance",
  "rivens.stat.multishot",
  "rivens.stat.fireRate",
  "rivens.stat.attackSpeed",
  "rivens.stat.damage",
  "rivens.stat.meleeDamage",
  "rivens.stat.reloadSpeed",
  "rivens.stat.statusChance",
  "rivens.stat.statusDuration",
  "rivens.stat.statusDamage",
  "rivens.stat.punchThrough",
  "rivens.stat.magazineCapacity",
  "rivens.stat.ammoMaximum",
  "rivens.stat.weaponRecoil",
  "rivens.stat.zoom",
  "rivens.stat.projectileSpeed",
  "rivens.stat.damageToGrineer",
  "rivens.stat.damageToCorpus",
  "rivens.stat.damageToInfested",
  "rivens.stat.damageToOrokin",
  "rivens.stat.damageToTechrot",
  "rivens.stat.damageToScaldra",
  "rivens.stat.range",
  "rivens.stat.comboDuration",
  "rivens.stat.finisherDamage",
  "rivens.stat.heavyAttackEfficiency",
  "rivens.stat.initialCombo",
  "rivens.stat.comboCountChance",
  "rivens.stat.extraComboCountChance",
  "rivens.stat.ammoEfficiency",
  "rivens.stat.weakPointDamage",
  "rivens.stat.weakPointCritChance",
  "rivens.stat.holsterReload",
  "rivens.stat.heavyAttackMeleeDamage",
  "rivens.stat.heavyAttackWindUp",
  "rivens.stat.parryAngle",
  "rivens.stat.slamAttackDamage",
  "rivens.detail.similarOnWfm",
  "rivens.detail.auctionsChip",
  "rivens.detail.auctionsChipTitle",
  "rivens.detail.noSimilarFound",
  "settings.overlayTitle",
  "settings.rivenOverlay",
  "stats.filterPurchase",
  "stats.filterSale",
  "stats.filterTrade",
] as const satisfies readonly MessageKey[];

// Same fallback chain as the renderer: a locale may be partial and every hole
// is served by English.
const DICTIONARIES: Record<string, Dictionary> = { en, de, fr, zh };

const DEFAULT_LOCALE = "en";
let activeLocale = DEFAULT_LOCALE;

/** Returns the newly active locale, or null when nothing changed. */
export function setOverlayLocale(code: unknown): string | null {
  const next = typeof code === "string" && DICTIONARIES[code] ? code : DEFAULT_LOCALE;
  if (next === activeLocale) return null;
  activeLocale = next;
  return next;
}

/** A string main renders itself (the tray menu), not an overlay key. These are
 *  outside OVERLAY_MESSAGE_KEYS because no overlay window asks for them, and the
 *  fallback keeps the menu readable if a catalogue ever loses the key. */
export function mainMessage(key: MessageKey, fallback: string): string {
  const dictionary = DICTIONARIES[activeLocale] ?? DICTIONARIES[DEFAULT_LOCALE];
  return dictionary[key] ?? DICTIONARIES[DEFAULT_LOCALE][key] ?? fallback;
}

interface OverlayMessageBundle {
  locale: string;
  messages: Record<string, string>;
}

export function overlayMessages(): OverlayMessageBundle {
  const dictionary = DICTIONARIES[activeLocale] ?? en;
  const messages: Record<string, string> = {};
  for (const key of OVERLAY_MESSAGE_KEYS) {
    messages[key] = dictionary[key] ?? en[key];
  }
  return { locale: activeLocale, messages };
}
