/** Rolls the bundled export has no range for, by the stat name the scanner reports:
 *  the Riven Splicer traits (Update 44.1), which later joined every roll pool, and
 *  the rolls Update 44 added. Only DE's live export grades them, so until it loads
 *  they are shown ungraded rather than given a made-up grade. */
export const SPLICED_RIVEN_TRAITS: ReadonlySet<string> = new Set([
  "Status Damage",
  "Corrosive",
  "Radiation",
  "Magnetic",
  "Viral",
  "Blast",
  "Gas",
  "Damage to Orokin",
  "Damage to Techrot",
  "Damage to Scaldra",
  "Ammo Efficiency",
  "Weak Point Damage",
  "Weak Point Critical Chance",
  "Magazine Reloaded/s when Holstered",
  "Melee Damage on Heavy Attack",
  "Heavy Attack Wind Up Speed",
  "Parry Angle",
  "Slam Attack Damage",
]);
