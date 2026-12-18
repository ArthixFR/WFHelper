// A localized client prints riven stats in its own words. DE's own label for
// each stat, from the game-language name table, turns them back into the English
// names the parser knows before it runs; every repair downstream stays English.

import { foldDiacritics } from "../../config/shared/textNormalize";
import { getGameLocale } from "../../services/gameLocale";
import { rivenLabelTemplate } from "../../services/rivenLabels";
import { levenshteinDistance } from "../../services/rewardScannerUtils";

const UPGRADES = "/Lotus/Language/Upgrades/";

/** Riven stat locTags (ExportUpgrades) by the English stat name the parser reads.
 *  A stat printed two ways (rifle vs pistol fire rate) lists both. */
export const RIVEN_STAT_LABEL_TAGS: ReadonlyArray<readonly [english: string, locTag: string]> =
  Object.freeze([
    ["Critical Chance", `${UPGRADES}WeaponCritChance`],
    ["Critical Chance", `${UPGRADES}WeaponHeavyCritChance`],
    ["Critical Damage", `${UPGRADES}WeaponCritDamage`],
    ["Critical Chance for Slide Attack", `${UPGRADES}SlideAttackCritChanceModDesc`],
    ["Multishot", `${UPGRADES}WeaponMultishotModDesc`],
    ["Fire Rate", `${UPGRADES}WeaponFireRate`],
    ["Fire Rate", `${UPGRADES}FireRateModDesc`],
    ["Attack Speed", `${UPGRADES}WeaponMeleeAttackSpeed`],
    ["Damage", `${UPGRADES}WeaponDamageModDesc`],
    ["Melee Damage", `${UPGRADES}MeleeDamageBuffDesc`],
    ["Reload Speed", `${UPGRADES}WeaponReloadSpeedModDesc`],
    ["Status Chance", `${UPGRADES}StatusChance`],
    ["Status Duration", `${UPGRADES}WeaponProcTimeModDesc`],
    ["Punch Through", `${UPGRADES}WeaponPunctureDepthModDesc`],
    ["Magazine Capacity", `${UPGRADES}WeaponClipMaxModDesc`],
    ["Ammo Maximum", `${UPGRADES}WeaponMaxAmmoModDesc`],
    ["Weapon Recoil", `${UPGRADES}WeaponRecoilModDesc`],
    ["Zoom", `${UPGRADES}WeaponZoomModDesc`],
    ["Projectile Speed", `${UPGRADES}WeaponProjectileSpeedModDesc`],
    ["Impact", `${UPGRADES}WeaponImpactDamage`],
    ["Puncture", `${UPGRADES}WeaponPunctureDamage`],
    ["Slash", `${UPGRADES}WeaponSlashDamage`],
    ["Cold", `${UPGRADES}WeaponFreezeDamage`],
    ["Heat", `${UPGRADES}WeaponFireDamage`],
    ["Electricity", `${UPGRADES}WeaponElectricityDamage`],
    ["Toxin", `${UPGRADES}WeaponPoisonDamage`],
    ["Damage to Grineer", `${UPGRADES}WeaponFactionDamageGrineerDesc`],
    ["Damage to Corpus", `${UPGRADES}WeaponFactionDamageCorpusDesc`],
    ["Damage to Infested", `${UPGRADES}WeaponFactionDamageInfestedDesc`],
    ["Range", `${UPGRADES}WeaponRangeModDesc`],
    ["Combo Duration", `${UPGRADES}ComboDurationSimpleModDesc`],
    ["Finisher Damage", `${UPGRADES}WeaponMeleeFinisherDmgModDesc`],
    ["Heavy Attack Efficiency", `${UPGRADES}WeaponMeleeComboUsageEfficiency`],
    ["Initial Combo", `${UPGRADES}ComboInitialBonusModDesc`],
    ["Chance to Gain Combo Count", `${UPGRADES}ComboPointsMissOnHitMod`],
    ["Additional Combo Count Chance", `${UPGRADES}MeleeComboGainExtraChance`],
    // Update 44 rolls and spliced traits. Ammo Efficiency first reused a Viper mod's label.
    ["Ammo Efficiency", "/Lotus/Language/Mods/ViperUnlimitedAmmo_desc"],
    ["Ammo Efficiency", `${UPGRADES}RadiationAmmoEfficiencyPistolModDesc`],
    ["Melee Damage on Heavy Attack", `${UPGRADES}MeleeDamageBuffOnHeavyDesc`],
    ["Status Damage", `${UPGRADES}WeaponStatusDamage`],
    ["Corrosive", `${UPGRADES}WeaponCorrosiveDamage`],
    ["Radiation", `${UPGRADES}WeaponRadiationDamage`],
    ["Magnetic", `${UPGRADES}WeaponMagneticDamage`],
    ["Viral", `${UPGRADES}WeaponViralDamage`],
    ["Blast", `${UPGRADES}WeaponExplosionDamage`],
    ["Gas", `${UPGRADES}WeaponGasDamage`],
    ["Damage to Orokin", `${UPGRADES}WeaponFactionDamageCorruptedDesc`],
    ["Damage to Techrot", `${UPGRADES}WeaponFactionDamageTechrotDesc`],
    ["Damage to Scaldra", `${UPGRADES}WeaponFactionDamageScaldraDesc`],
    ["Parry Angle", `${UPGRADES}ParryAngleNoPercentModDesc`],
    ["Heavy Attack Wind Up Speed", `${UPGRADES}WeaponHeavyChargeSpeed`],
    ["Weak Point Damage", `${UPGRADES}WeaponWeakpointDamage`],
    ["Weak Point Critical Chance", `${UPGRADES}WeaponWeakpointCriticalChance`],
    ["Magazine Reloaded/s when Holstered", `${UPGRADES}WeaponHolsteredAutoReloadRate`],
    ["Slam Attack Damage", `${UPGRADES}WeaponMeleeSlamDmgBonusModDesc`],
  ]);

/** A card may print an element's own name instead of its riven label. */
const LABEL_ALIASES: Readonly<
  Record<string, ReadonlyArray<readonly [english: string, label: string]>>
> = Object.freeze({
  fr: [["Blast", "Explosion"]],
});

/** The bracketed qualifiers two labels carry, worded as the parser strips them. */
export const RIVEN_STAT_QUALIFIERS: Readonly<Record<string, string>> = Object.freeze({
  [`${UPGRADES}WeaponFireRate`]: "x2 for Bows",
  [`${UPGRADES}WeaponHeavyCritChance`]: "x2 for Heavy Attacks",
});

/** A label template ("|val|% de Cadence de Tir (x2 pour les Arcs)") without its
 *  value, unit and color tags, split from its bracketed qualifier. */
export function rivenLabelParts(template: string): { main: string; qualifier: string | null } {
  const text = String(template || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\|[^|]*\|/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:%|s)(?=\s|$)/, "")
    .trim();
  const bracket = /\(([^()]*)\)\s*$/.exec(text);
  if (!bracket) return { main: text, qualifier: null };
  return { main: text.slice(0, bracket.index).trim(), qualifier: bracket[1].trim() || null };
}

function tokensOf(text: string): string[] {
  return foldDiacritics(text)
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

interface Phrase {
  tokens: string[];
  key: string;
  english: string;
  /** A bracketed qualifier ("x2 pour les Arcs"), not a stat name. */
  qualifier: boolean;
}

interface PhraseTable {
  phrases: Phrase[];
  /** Every phrase as one alternation, one capture group each, longest first. */
  pattern: RegExp;
  englishLabels: RegExp;
  /** Every word of every label and qualifier, folded and lowercased. */
  words: ReadonlySet<string>;
}

// Between two words a capture may hold a space, an apostrophe, a hyphen or nothing
// at all ("l'Arme", "l Arme", "lArme"), but never a line break.
const WORD_GAP = String.raw`[^\p{L}\p{N}\n]*`;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildPhraseTable(): PhraseTable | null {
  const byKey = new Map<string, Phrase>();
  const add = (tokens: string[], english: string, qualifier = false): void => {
    if (tokens.length === 0) return;
    const key = tokens.join(" ");
    if (!byKey.has(key)) byKey.set(key, { tokens, key, english, qualifier });
  };

  for (const [english, tag] of RIVEN_STAT_LABEL_TAGS) {
    // Missing means the client prints the English label; the parser reads it as is.
    const template = rivenLabelTemplate(tag);
    if (!template) continue;
    const { main, qualifier } = rivenLabelParts(template);
    const tokens = tokensOf(main);
    add(tokens, english);
    // Leading particles ("de", "d'") are the first thing a capture drops.
    let core = tokens;
    while (core.length > 1 && core[0].length <= 2) core = core.slice(1);
    if (core.length < tokens.length) add(core, english);
    const englishQualifier = RIVEN_STAT_QUALIFIERS[tag];
    if (qualifier && englishQualifier) add(tokensOf(qualifier), englishQualifier, true);
  }
  for (const [english, label] of LABEL_ALIASES[getGameLocale()] ?? []) {
    const tokens = tokensOf(label);
    add(tokens, english);
    let core = tokens;
    while (core.length > 1 && core[0].length <= 2) core = core.slice(1);
    if (core.length < tokens.length) add(core, english);
  }
  if (byKey.size === 0) return null;

  const phrases = [...byKey.values()].sort((a, b) => b.key.length - a.key.length);
  const alternatives = phrases.map(
    (phrase) => `(${phrase.tokens.map(escapeRegExp).join(WORD_GAP)})`,
  );
  const english = [...new Set([...RIVEN_STAT_LABEL_TAGS.map(([label]) => label)])];
  return {
    phrases,
    pattern: new RegExp(
      String.raw`(?<![\p{L}\p{N}])(?:${alternatives.join("|")})(?![\p{L}\p{N}])`,
      "giu",
    ),
    englishLabels: new RegExp(String.raw`\b(?:${english.map(escapeRegExp).join("|")})\b`, "i"),
    words: new Set(phrases.flatMap((phrase) => phrase.tokens)),
  };
}

let cached: { locale: string; table: PhraseTable | null } | null = null;

function activePhraseTable(): PhraseTable | null {
  const locale = getGameLocale();
  if (cached?.locale !== locale) cached = { locale, table: buildPhraseTable() };
  return cached.table;
}

const HAS_VALUE = /[+\-–]\s*\d|(?:^|[^\p{L}])x\s*\d/iu;

function longestPhrase(line: string, table: PhraseTable): number {
  let longest = 0;
  for (const match of line.matchAll(table.pattern)) longest = Math.max(longest, match[0].length);
  return longest;
}

function replacePhrases(line: string, table: PhraseTable): string {
  return line.replace(table.pattern, (...args: unknown[]) => {
    const match = String(args[0]);
    const groups = args.slice(1, 1 + table.phrases.length);
    const offset = Number(args[1 + table.phrases.length]);
    const index = groups.findIndex((group) => group !== undefined);
    const english = index >= 0 ? table.phrases[index].english : match;
    const before = offset > 0 ? line.charAt(offset - 1) : " ";
    return /\s/.test(before) ? english : ` ${english}`;
  });
}

function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  return 1 - levenshteinDistance(a, b) / Math.max(a.length, b.length);
}

// The value leads every label in DE's templates; what follows it is the name.
const VALUE_HEAD =
  /^(.*?(?:[+\-\u2013]\s*\d+(?:[.,]\d+)?\s*[%s]?|(?:^|\s)x\s*\d+(?:[.,]\d+)?))(.*)$/iu;
// A stat line opens on its value. "Tir (x2 pour les Arcs)" and a bracketed
// qualifier carry one too, but they are the tail of the line above.
const STARTS_WITH_VALUE = /^[^\p{L}\d+\-\u2013(]{0,2}(?:[+\-\u2013]\s*\d|x\s*\d)/iu;
const MIN_FUZZY_SIMILARITY = 0.8;
const FUZZY_MARGIN = 0.04;
const MIN_FUZZY_CHARS = 4;
const MIN_PREFIX_CHARS = 6;

function nameTail(line: string): { head: string; tail: string[] } | null {
  const split = VALUE_HEAD.exec(line);
  return split ? { head: split[1].trimEnd(), tail: tokensOf(split[2]) } : null;
}

// Words a label leaves unexplained cost it in proportion to the read they cover,
// so "de Degats" cannot claim "de Deegats Critiques" from Critical Damage.
const LEFTOVER_WEIGHT = 0.5;

function meaningfulLength(tokens: string[]): number {
  return tokens
    .filter((token) => token.length >= 3 && /\p{L}/u.test(token))
    .reduce((sum, token) => sum + token.length + 1, 0);
}

function withoutQualifiers(
  tail: string[],
  table: PhraseTable,
): { tail: string[]; qualifierSpan: number } {
  let out = tail;
  let qualifierSpan = 0;
  for (const phrase of table.phrases) {
    if (!phrase.qualifier) continue;
    const at = out.findIndex((_, index) =>
      phrase.tokens.every((token, offset) => out[index + offset] === token),
    );
    if (at >= 0) {
      out = [...out.slice(0, at), ...out.slice(at + phrase.tokens.length)];
      qualifierSpan += phrase.key.length;
    }
  }
  return { tail: out, qualifierSpan };
}

// A misread letter breaks an exact match ("Chamces de Critiqve"). Each label is
// aligned with the start of the name, at every length, and the best stat wins
// when it clears the floor by a margin over the next one.
function closestPhrase(tail: string[], table: PhraseTable): Phrase | null {
  const whole = tail.join(" ");
  if (whole.length < MIN_FUZZY_CHARS) return null;
  // Best score per stat, so a stat's two spellings never count as rivals.
  const byStat = new Map<string, { score: number; phrase: Phrase }>();
  for (const phrase of table.phrases) {
    if (phrase.qualifier) continue;
    let score = 0;
    for (let take = 1; take <= tail.length; take += 1) {
      const leftover = meaningfulLength(tail.slice(take)) / whole.length;
      const aligned = similarity(tail.slice(0, take).join(" "), phrase.key);
      score = Math.max(score, aligned - LEFTOVER_WEIGHT * leftover);
    }
    const held = byStat.get(phrase.english);
    if (!held || score > held.score) byStat.set(phrase.english, { score, phrase });
  }
  const [best, runnerUp] = [...byStat.values()].sort((a, b) => b.score - a.score);
  if (!best || best.score < MIN_FUZZY_SIMILARITY) return null;
  if (runnerUp && best.score - runnerUp.score < FUZZY_MARGIN) return null;
  return best.phrase;
}

const DAMAGE_TYPES: ReadonlySet<string> = new Set([
  "Impact",
  "Puncture",
  "Slash",
  "Cold",
  "Heat",
  "Electricity",
  "Toxin",
  "Corrosive",
  "Radiation",
  "Magnetic",
  "Viral",
  "Blast",
  "Gas",
]);

// A damage type prints after its element icon, which the reader can glue on as
// a letter or two ("+98,3% WFeu"). A short name is too close to its glued form
// for the alignment floor, so the icon is cut off and the rest must match exactly.
function iconGluedDamageType(tail: string[], table: PhraseTable): Phrase | null {
  const [word, ...rest] = tail;
  if (!word || rest.some((token) => token.length >= 3)) return null;
  for (let cut = 1; cut <= 2; cut += 1) {
    const name = word.slice(cut);
    if (name.length < 3) break;
    const phrase = table.phrases.find(
      (candidate) => candidate.key === name && DAMAGE_TYPES.has(candidate.english),
    );
    if (phrase) return phrase;
  }
  return null;
}

// The capture lost the wrapped half ("-106% de Duree de"). The head alone names
// the stat when every label it can begin belongs to that one stat; the last
// word may be clipped mid-glyph, or carry one misread letter ("l'Attacue").
const MIN_SLIPPED_WORD_CHARS = 5;
function completedLabel(tail: string[], table: PhraseTable): string | null {
  if (tail.length < 2 || tail.join(" ").length < MIN_PREFIX_CHARS) return null;
  const last = tail.length - 1;
  const stats = new Set<string>();
  for (const phrase of table.phrases) {
    if (phrase.qualifier || phrase.tokens.length <= tail.length) continue;
    let slipped = false;
    const fits = tail.every((token, index) => {
      const want = phrase.tokens[index];
      if (token === want) return true;
      if (index === last && token.length >= 3 && want.startsWith(token)) return true;
      // One word of the head may carry one misread letter ("d'Ffficacite des").
      if (slipped || token.length < MIN_SLIPPED_WORD_CHARS) return false;
      const target = index === last ? want.slice(0, token.length) : want;
      slipped = levenshteinDistance(token, target) <= 1;
      return slipped;
    });
    if (fits) stats.add(phrase.english);
  }
  return stats.size === 1 ? [...stats][0] : null;
}

interface LineReading {
  text: string;
  named: boolean;
  /** Length of the label the name was read as; a join must name a longer one. */
  span: number;
}

/** One line with its stat named in English. A value line is read by alignment;
 *  anything else (a lone qualifier, a name under an orphan value) by exact match. */
function translateLine(line: string, table: PhraseTable): LineReading {
  const split = HAS_VALUE.test(line) ? nameTail(line) : null;
  if (split) {
    // A whole qualifier counts toward the span, so the line that closes it joins.
    const { tail, qualifierSpan } = withoutQualifiers(split.tail, table);
    const phrase = closestPhrase(tail, table) ?? iconGluedDamageType(tail, table);
    if (phrase) {
      return {
        text: `${split.head} ${phrase.english}`,
        named: true,
        span: phrase.key.length + qualifierSpan,
      };
    }
    const completed = completedLabel(tail, table);
    if (completed) {
      return {
        text: `${split.head} ${completed}`,
        named: true,
        span: tail.join(" ").length + qualifierSpan,
      };
    }
  }
  const replaced = replacePhrases(line, table);
  return {
    text: replaced,
    named: table.englishLabels.test(replaced),
    span: longestPhrase(line, table),
  };
}

// A narrow card wraps a long label over three lines ("+126,5% de Chances de" /
// "Critique pour l'Attaque" / "Glissée"). Joining one line only names the
// shorter stat the label begins with (Critical Chance).
const MAX_WRAPPED_LABEL_LINES = 2;
// A line with no letter and no value inside a wrapped label is a low-confidence
// speck the reader picked up ("1"), not part of the label.
const SPECK_LINE = /^[^\p{L}+\-–]{0,2}$/u;

// Long localized labels wrap onto following lines, and a value can sit on its
// own line above its name. Following lines join a value line while they do not
// open a stat of their own, as far as the joined text names a stat the line
// alone did not, or reads as a longer label than the shorter join did.
function translateLines(lines: string[], table: PhraseTable): string[] {
  const out: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    let best = translateLine(line, table);
    let consumed = 0;
    if (HAS_VALUE.test(line)) {
      let joinedText = line.trimEnd();
      let wrapped = 0;
      for (let at = index + 1; at < lines.length && wrapped < MAX_WRAPPED_LABEL_LINES; at += 1) {
        const next = lines[at].trim();
        if (!next || STARTS_WITH_VALUE.test(next)) break;
        if (SPECK_LINE.test(next)) continue;
        wrapped += 1;
        joinedText = `${joinedText} ${next}`;
        const joined = translateLine(joinedText, table);
        if (joined.named && (!best.named || joined.span > best.span)) {
          best = joined;
          consumed = at - index;
        }
      }
    }
    out.push(best.text);
    index += consumed;
  }
  return out;
}

/** A word of a stat label in the game language ("additionnels", "lourdes"). A
 *  line of such words above the first stat is the wrapped tail of a stat the
 *  crop cut off, not the riven's title. False while the game language is English. */
export function isLocalizedLabelWord(word: string): boolean {
  return activePhraseTable()?.words.has(foldDiacritics(word).toLowerCase()) ?? false;
}

/** Rewrites a localized riven stat read with the English stat names; returns the
 *  text untouched while the game language is English. */
export function localizeRivenStatText(text: string): string {
  if (!text) return text;
  const table = activePhraseTable();
  if (!table) return text;
  return translateLines(foldDiacritics(text).split(/\r?\n/), table).join("\n");
}
