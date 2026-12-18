import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { setGameLocale } from "../../services/gameLocale";
import { parseRivenStats, type RivenStat } from "../../ipc/overlay/rivenScanText";
import {
  RIVEN_STAT_LABEL_TAGS,
  RIVEN_STAT_QUALIFIERS,
  localizeRivenStatText,
  rivenLabelParts,
} from "../../ipc/overlay/rivenStatLocale";

// The bundled name table, over DE's own string table for the rolls it lags behind on.
function nameTable(locale: string): Record<string, string> {
  const read = (...parts: string[]): Record<string, string> =>
    JSON.parse(fs.readFileSync(path.resolve(process.cwd(), ...parts), "utf-8")) as Record<
      string,
      string
    >;
  return {
    ...read("node_modules", "warframe-public-export-plus", `dict.${locale}.json`),
    ...read("src", "data", "itemNames", `${locale}.json`),
  };
}

function summary(stats: RivenStat[]): Array<[string, boolean, number | null]> {
  return stats.map((stat) => [stat.name, stat.positive, stat.value]);
}

afterEach(() => {
  setGameLocale("en");
});

describe("riven stat label table", () => {
  // The English text of every tag must clean to the name it is filed under, or a
  // typo in a tag would silently translate a stat into the wrong one.
  it("files every tag under the stat DE's English label names", () => {
    const english = nameTable("en");
    for (const [label, tag] of RIVEN_STAT_LABEL_TAGS) {
      expect(english[tag], tag).toBeTypeOf("string");
      const { main, qualifier } = rivenLabelParts(english[tag]);
      expect(main, tag).toBe(label);
      expect(qualifier, tag).toBe(RIVEN_STAT_QUALIFIERS[tag] ?? null);
    }
  });

  it("ships a French label for every stat French actually renames", () => {
    const english = nameTable("en");
    const french = nameTable("fr");
    for (const [, tag] of RIVEN_STAT_LABEL_TAGS) {
      if (english[tag] === "|val|% <DT_IMPACT_COLOR>Impact") continue;
      expect(french[tag], tag).toBeTypeOf("string");
    }
  });

  it("strips the value, unit, color tag and qualifier from a template", () => {
    expect(rivenLabelParts("|val|% de Cadence de Tir (x2 pour les Arcs)")).toEqual({
      main: "de Cadence de Tir",
      qualifier: "x2 pour les Arcs",
    });
    expect(rivenLabelParts("|val|% <DT_FIRE_COLOR>Feu").main).toBe("Feu");
    expect(rivenLabelParts("|val|s Durée de Combo").main).toBe("Durée de Combo");
    expect(rivenLabelParts("|val| % Krit. Chance").main).toBe("Krit. Chance");
  });
});

describe("localized riven stat reads", () => {
  it("leaves the text alone while the game language is English", () => {
    const text = "+120,5% de Dégâts Critiques";
    expect(localizeRivenStatText(text)).toBe(text);
  });

  it("reads a French card", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      [
        "Soma Critacron",
        "+120,5% de Chances de Critique",
        "+95,3% de Dégâts Critiques",
        "+60,1% de Tir Multiple",
        "-35,2% de Recul de l'Arme",
      ].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Critical Chance", true, 120.5],
      ["Critical Damage", true, 95.3],
      ["Multishot", true, 60.1],
      ["Weapon Recoil", true, 35.2],
    ]);
  });

  // Spliced traits come from DE's own string table, so every client language has them.
  it("reads spliced traits on a Russian card", () => {
    setGameLocale("ru");
    const stats = parseRivenStats(
      [
        "+150,2% шанс крит. урона",
        "+85,2% к урону по уязвимым местам",
        "+90,1% коррозийного урона",
      ].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Critical Chance", true, 150.2],
      ["Weak Point Damage", true, 85.2],
      ["Corrosive", true, 90.1],
    ]);
  });

  it("reads a French spliced trait from DE's label", () => {
    setGameLocale("fr");
    const stats = parseRivenStats("+85,2% de Dégâts aux Points Faibles");
    expect(summary(stats)).toEqual([["Weak Point Damage", true, 85.2]]);
  });

  it("reads what the Paddle model returns: no accents, a misread letter", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      [
        "+120,5% de Chamces de Critiqve",
        "+88,4% de Degats Critiques",
        "x1,32 points de Degats aux Grineers",
        "-40,1% de Vitesse de Recharge",
      ].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Critical Chance", true, 120.5],
      ["Critical Damage", true, 88.4],
      ["Damage to Grineer", true, 1.32],
      ["Reload Speed", false, 40.1],
    ]);
  });

  it("joins a label that wrapped onto the next line", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      [
        "+95,3% de Chances de Critique pour",
        "l'Attaque Glissée",
        "+120,5%",
        "de Dégâts en Mêlée",
      ].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Critical Chance for Slide Attack", true, 95.3],
      ["Melee Damage", true, 120.5],
    ]);
  });

  it("drops the bow and heavy attack qualifiers like the English ones", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      [
        "+60,2% de Cadence de Tir (x2 pour les Arcs)",
        "+90% de Chances de Critique (x2 pour les Attaques Lourdes)",
        "+8,5s Durée de Combo",
        "+1,2 Portée",
      ].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Fire Rate", true, 60.2],
      ["Critical Chance", true, 90],
      ["Combo Duration", true, 8.5],
      ["Range", true, 1.2],
    ]);
  });

  it("reads element stats by their French names", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      ["+90,1% Feu", "+85% Glace", "+60% Électrique", "+77,7% Poison"].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Heat", true, 90.1],
      ["Cold", true, 85],
      ["Electricity", true, 60],
      ["Toxin", true, 77.7],
    ]);
  });

  it("still reads an English card while the game language says French", () => {
    setGameLocale("fr");
    const stats = parseRivenStats("+120.5% Critical Chance\n+95.3% Multishot\n-35.2% Zoom");
    expect(summary(stats)).toEqual([
      ["Critical Chance", true, 120.5],
      ["Multishot", true, 95.3],
      ["Zoom", false, 35.2],
    ]);
  });

  it("uses the same table for any shipped language", () => {
    setGameLocale("de");
    const stats = parseRivenStats("+120,5 % Krit. Chance\n+95,3 % Mehrfachschuss");
    expect(summary(stats)).toEqual([
      ["Critical Chance", true, 120.5],
      ["Multishot", true, 95.3],
    ]);
  });
});

// PaddleOCR transcripts of a French client at 90% interface scale, where every
// label wraps onto two lines (tests/fixtures/riven/*-cedo-fr.png).
describe("French cards as the reader returns them", () => {
  it("joins a label whose tail carries the bow qualifier", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      [
        "Cedo Fevadra",
        "+131,7% de Cadence de",
        "Tir (x2 pour les Arcs)",
        "+74,9% de Vitesse de",
        "Recharge",
        "-54,9% de Chances de",
        "Statut",
      ].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Fire Rate", true, 131.7],
      ["Reload Speed", true, 74.9],
      ["Status Chance", false, 54.9],
    ]);
  });

  it("joins a tail the reader garbled ('I'Arme', 'Critiquere')", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      [
        "+101,2% de Chances de",
        "Critiquere",
        "+106% de Duree de",
        "Statut",
        "-101,1% de Recul de",
        "I'Arme",
        "-85,1% de Cadence de Tir",
        "(x2 pour les Arcs)",
      ].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Critical Chance", true, 101.2],
      ["Status Duration", true, 106],
      ["Weapon Recoil", true, 101.1],
      ["Fire Rate", false, 85.1],
    ]);
  });

  it("completes a label whose tail line the reader lost", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      ["+106% de Duree de", "-101,1% de Recul de", "-85,1% de Cadence de Tir"].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Status Duration", true, 106],
      ["Weapon Recoil", true, 101.1],
      ["Fire Rate", false, 85.1],
    ]);
  });

  it("leaves a cut label alone when it could begin two stats", () => {
    setGameLocale("fr");
    // "de Chances de" begins Critical Chance, Status Chance and the slide stat.
    expect(localizeRivenStatText("+101,2% de Chances de")).toBe("+101,2% de Chances de");
  });
});

// Live reads from the installed overlay (main.log), French client at 90%.
describe("French cards read live in game", () => {
  it("reads a misspelt label across its wrap as the longer stat", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      [
        "ao",
        "+139,6% de Déegats",
        "Critiques",
        "+179,9% de Chances de",
        "Critique",
        "x1,48 points de Dégats",
        "aux Corpus",
        "-56% de Zoom",
      ].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Critical Damage", true, 139.6],
      ["Critical Chance", true, 179.9],
      ["Damage to Corpus", true, 1.48],
      ["Zoom", false, 56],
    ]);
  });

  it("does not settle for the short label when the wrapped word is misread", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      ["+110,2% de Dégats", "Critiqves", "+142,5% de Tir Multiple", "-20,1% de Zoom"].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Critical Damage", true, 110.2],
      ["Multishot", true, 142.5],
      ["Zoom", false, 20.1],
    ]);
  });

  it("reads a faction multiplier curse", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      [
        "otu Hcctaca",
        "+109,4% de Chances de",
        "Critique",
        "+110,2% de Dégats",
        "Critiques",
        "+142,5% de Tir Multiple",
        "x0,57 points de Dégats",
        "aux Corpus",
      ].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Critical Chance", true, 109.4],
      ["Critical Damage", true, 110.2],
      ["Multishot", true, 142.5],
      ["Damage to Corpus", false, 0.57],
    ]);
  });
});

// A live Boar Prime roll in French: the reader returned this card four times
// without its Ammo Efficiency line and reported the read incomplete.
describe("Update 44 rolls", () => {
  it("reads French Ammo Efficiency from the older mod's label", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      [
        "Boar Parci-ignitak",
        "+54,8% de Vitesse de",
        "Recharge",
        "+102,1% W Feu",
        "+54% à l'Efficacité des",
        "Munitions",
        "x0,58 points de Dégâts",
        "aux Grineers.",
      ].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Reload Speed", true, 54.8],
      ["Heat", true, 102.1],
      ["Ammo Efficiency", true, 54],
      ["Damage to Grineer", false, 0.58],
    ]);
  });

  it("reads the French labels of the new rolls", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      [
        "+88,1% de Chances de Critique sur Points Faibles",
        "+61,4% de Dégâts aux Points Faibles",
        "+40,2% du Chargeur Rechargé/s lorsque Rengainé",
        "-12,5% de Vitesse d'Élan d'Attaque Lourde",
      ].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Weak Point Critical Chance", true, 88.1],
      ["Weak Point Damage", true, 61.4],
      ["Magazine Reloaded/s when Holstered", true, 40.2],
      ["Heavy Attack Wind Up Speed", false, 12.5],
    ]);
  });

  it("joins French labels of the new rolls wrapped onto two lines", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      [
        "+77,3% de Dégâts de Frappe",
        "au Sol",
        "+20,4 Angle de Parade",
        "+95,6% Explosif",
        "+60,1% de Dégâts de Mêlée",
        "sur Attaque Lourde",
      ].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Slam Attack Damage", true, 77.3],
      ["Parry Angle", true, 20.4],
      ["Blast", true, 95.6],
      ["Melee Damage on Heavy Attack", true, 60.1],
    ]);
  });

  it("reads the English names of the new rolls", () => {
    const stats = parseRivenStats(
      [
        "+88.1% Weak Point Critical Chance",
        "+61.4% Weak Point Damage",
        "+40.2% Melee Damage on Heavy Attack",
        "-12.5% Heavy Attack Wind Up Speed",
      ].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Weak Point Critical Chance", true, 88.1],
      ["Weak Point Damage", true, 61.4],
      ["Melee Damage on Heavy Attack", true, 40.2],
      ["Heavy Attack Wind Up Speed", false, 12.5],
    ]);
  });
});

// Update 44.1 spliced traits: the Riven Splicer merges two stats into one the
// public export does not list yet.
describe("spliced traits", () => {
  it("reads the French status damage trait instead of plain damage", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      [
        "Tciaiicaayea",
        "+101,9% *Glace",
        "+101,6% de Dégats",
        "d'Effet de Statut",
        "+102,3% de Chances de",
        "Statut",
        "-86,2% de Chances de",
        "Critique",
      ].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Cold", true, 101.9],
      ["Status Damage", true, 101.6],
      ["Status Chance", true, 102.3],
      ["Critical Chance", false, 86.2],
    ]);
  });

  it("reads French combined elements and the new factions", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      ["+98,4% Corrosif", "+101,2% Magnétique", "x1,52 points de Dégâts", "aux Orokin"].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Corrosive", true, 98.4],
      ["Magnetic", true, 101.2],
      ["Damage to Orokin", true, 1.52],
    ]);
  });

  it("reads the English names of the same traits", () => {
    const stats = parseRivenStats(
      ["+101.6% Status Damage", "+98.4% Viral", "x1.52 Damage", "to Scaldra"].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Status Damage", true, 101.6],
      ["Viral", true, 98.4],
      ["Damage to Scaldra", true, 1.52],
    ]);
  });
});

describe("element icons glued to the name", () => {
  // Live Ignis Wraith read: the fire icon came back as a "W" on "Feu".
  it("reads a damage type whose icon the reader glued on as a letter", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      [
        "Ignis Visi-ignicron",
        "+187,2% de Dégats",
        "+157,9% de Chances de",
        "Critique",
        "+98,3% WFeu",
        "x0,6 points de Dégats aux",
        "Infestés",
      ].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Damage", true, 187.2],
      ["Critical Chance", true, 157.9],
      ["Heat", true, 98.3],
      ["Damage to Infested", false, 0.6],
    ]);
  });
});

// Live reads of a French Sancti Magistar card whose four labels each wrap over
// two or three lines, so neither crop holds the whole card.
describe("French labels wrapped over three lines", () => {
  const titleSeen = (lines: string[]) => {
    const diagnostics: { droppedLines: string[]; titleSeen?: boolean } = { droppedLines: [] };
    parseRivenStats(lines.join("\n"), diagnostics);
    return diagnostics.titleSeen;
  };

  it("reads every stat of a card the text-bounds crop holds whole", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      [
        "Magistar Laci--",
        "critanent",
        "+72,1% de Chances de",
        "Points de Combo",
        "Additionnels",
        "+214,6% de Chances de",
        "Critique (x2 pour les",
        "Attaques Lourdes)",
        "+126,5% de Chances de",
        "Critique pour 'Attaque",
        "Glissee",
        "-677% d'Ffficacité des",
      ].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Additional Combo Count Chance", true, 72.1],
      ["Critical Chance", true, 214.6],
      ["Critical Chance for Slide Attack", true, 126.5],
      ["Heavy Attack Efficiency", false, 67.7],
    ]);
  });

  // Joining one line only read "Chances de Critique pour l'Attaque" as Critical
  // Chance, which the 214,6% line already held, so the slide stat vanished.
  it("keeps the slide critical chance apart from the heavy attack one", () => {
    setGameLocale("fr");
    const lines = [
      "Additionnels",
      "+214,6% de Chances de",
      "Critique (x2 pour les",
      "1",
      "Attaques Lourdes)",
      "+126,5% de Chances de",
      "Critique pour I'Attaque",
      "Glissée",
      "-67,7% d'Efficacité des",
      "1",
      "Attaques Lourdes",
    ];
    expect(summary(parseRivenStats(lines.join("\n")))).toEqual([
      ["Critical Chance", true, 214.6],
      ["Critical Chance for Slide Attack", true, 126.5],
      ["Heavy Attack Efficiency", false, 67.7],
    ]);
    // "Additionnels" is the tail of the stat the band cut off, not the title.
    expect(titleSeen(lines)).toBe(false);
  });

  it("names the slide stat from a cut label with one misread letter", () => {
    setGameLocale("fr");
    const stats = parseRivenStats(
      [
        "Magistar Laci-",
        "critanent",
        "+72,1% de Chances de",
        "Points de Combo",
        "Additionnels",
        "+214,6% de Chances de",
        "Critique (x2 pour les",
        "Attaques Lourdes)",
        "+126,5% de Chances de",
        "Critique pour l'Attacue.",
      ].join("\n"),
    );
    expect(summary(stats)).toEqual([
      ["Additional Combo Count Chance", true, 72.1],
      ["Critical Chance", true, 214.6],
      ["Critical Chance for Slide Attack", true, 126.5],
    ]);
  });

  it("does not take a wrapped qualifier tail at the top for the title", () => {
    setGameLocale("fr");
    const lines = [
      "Attaques Lourdes)",
      "+126,5% de Chances de",
      "Critique pour I'Attaque",
      "Glissée",
      "+146,9% de Dégats de",
      "Mélee sur Attaque Lourde",
      "-48,6% de Vitesse",
      "d'Attaque",
    ];
    expect(summary(parseRivenStats(lines.join("\n")))).toEqual([
      ["Critical Chance for Slide Attack", true, 126.5],
      ["Melee Damage on Heavy Attack", true, 146.9],
      ["Attack Speed", false, 48.6],
    ]);
    expect(titleSeen(lines)).toBe(false);
    expect(titleSeen(["Magistar Laci-", "critanent", ...lines.slice(1)])).toBe(true);
  });
});
