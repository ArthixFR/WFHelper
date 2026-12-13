// Riven stats travel in English everywhere: the scan, the grading tables and
// the warframe.market search all join on those names. Only the label a player
// reads is translated, so this maps every English spelling to its message key.
// Shared by the app (Svelte) and the riven overlay window.

/** @type {Record<string, string>} lowercase English name -> message key */
const RIVEN_STAT_LABEL_KEYS = {
  "critical chance": "rivens.stat.criticalChance",
  "critical damage": "rivens.stat.criticalDamage",
  "critical chance for slide attack": "rivens.stat.slideCritChance",
  "critical chance on slide attack": "rivens.stat.slideCritChance",
  "slide attack": "rivens.stat.slideCritChance",
  multishot: "rivens.stat.multishot",
  "fire rate": "rivens.stat.fireRate",
  "attack speed": "rivens.stat.attackSpeed",
  damage: "rivens.stat.damage",
  "base damage": "rivens.stat.damage",
  "melee damage": "rivens.stat.meleeDamage",
  "reload speed": "rivens.stat.reloadSpeed",
  "status chance": "rivens.stat.statusChance",
  "status duration": "rivens.stat.statusDuration",
  "status damage": "rivens.stat.statusDamage",
  "punch through": "rivens.stat.punchThrough",
  "magazine capacity": "rivens.stat.magazineCapacity",
  "ammo maximum": "rivens.stat.ammoMaximum",
  "weapon recoil": "rivens.stat.weaponRecoil",
  recoil: "rivens.stat.weaponRecoil",
  zoom: "rivens.stat.zoom",
  "projectile speed": "rivens.stat.projectileSpeed",
  impact: "pt.element.impact",
  "impact damage": "pt.element.impact",
  puncture: "pt.element.puncture",
  "puncture damage": "pt.element.puncture",
  slash: "pt.element.slash",
  "slash damage": "pt.element.slash",
  cold: "pt.element.cold",
  "cold damage": "pt.element.cold",
  heat: "pt.element.heat",
  "heat damage": "pt.element.heat",
  electricity: "pt.element.electric",
  "electric damage": "pt.element.electric",
  toxin: "pt.element.toxin",
  "toxin damage": "pt.element.toxin",
  corrosive: "pt.element.corrosive",
  radiation: "pt.element.radiation",
  magnetic: "pt.element.magnetic",
  viral: "pt.element.viral",
  blast: "pt.element.blast",
  gas: "pt.element.gas",
  "damage to grineer": "rivens.stat.damageToGrineer",
  "damage vs grineer": "rivens.stat.damageToGrineer",
  "damage to corpus": "rivens.stat.damageToCorpus",
  "damage vs corpus": "rivens.stat.damageToCorpus",
  "damage to infested": "rivens.stat.damageToInfested",
  "damage vs infested": "rivens.stat.damageToInfested",
  "damage to orokin": "rivens.stat.damageToOrokin",
  "damage to techrot": "rivens.stat.damageToTechrot",
  "damage to scaldra": "rivens.stat.damageToScaldra",
  range: "rivens.stat.range",
  "combo duration": "rivens.stat.comboDuration",
  "finisher damage": "rivens.stat.finisherDamage",
  "heavy attack efficiency": "rivens.stat.heavyAttackEfficiency",
  "channeling efficiency": "rivens.stat.heavyAttackEfficiency",
  "initial combo": "rivens.stat.initialCombo",
  "channeling damage": "rivens.stat.initialCombo",
  "chance to gain combo count": "rivens.stat.comboCountChance",
  "additional combo count chance": "rivens.stat.extraComboCountChance",
  "chance to gain extra combo count": "rivens.stat.extraComboCountChance",
  "ammo efficiency": "rivens.stat.ammoEfficiency",
  "weak point damage": "rivens.stat.weakPointDamage",
  "weak point critical chance": "rivens.stat.weakPointCritChance",
  "magazine reloaded/s when holstered": "rivens.stat.holsterReload",
  // How a listing spells it: WFM's url_name drops the slash.
  "magazine reloaded s when holstered": "rivens.stat.holsterReload",
  "melee damage on heavy attack": "rivens.stat.heavyAttackMeleeDamage",
  "heavy attack wind up speed": "rivens.stat.heavyAttackWindUp",
  "parry angle": "rivens.stat.parryAngle",
  "slam attack damage": "rivens.stat.slamAttackDamage",
};

/** Message key for an English riven stat name, or null when none is known.
 *  @param {string | null | undefined} name */
export function rivenStatLabelKey(name) {
  const lookup = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
  return RIVEN_STAT_LABEL_KEYS[lookup] || null;
}

/**
 * The stat name in the reader's language. warframe.market names two stats at
 * once ("Fire Rate / Attack Speed"), so each half is looked up on its own. A name
 * with no known key is returned as it came.
 * @param {string | null | undefined} name
 * @param {(key: any) => string} translate
 */
export function localizeRivenStatName(name, translate) {
  const text = String(name || "");
  const parts = text.split(/\s+\/\s+/);
  const keys = parts.map(rivenStatLabelKey);
  if (keys.every((key) => key === null)) return text;
  return parts.map((part, index) => (keys[index] ? translate(keys[index]) : part)).join(" / ");
}
