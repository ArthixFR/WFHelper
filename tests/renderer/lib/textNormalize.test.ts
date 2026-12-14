import { describe, expect, it } from "vitest";

import { displayCase, foldDiacritics, titleCase } from "../../../config/shared/textNormalize.js";

describe("titleCase", () => {
  it("capitalises each word over a lowercased base", () => {
    expect(titleCase("cambion")).toBe("Cambion");
    expect(titleCase("EXTERMINATION")).toBe("Extermination");
    expect(titleCase("bounty rescue")).toBe("Bounty Rescue");
    expect(titleCase("MOBILE_DEFENSE".replace(/_/g, " "))).toBe("Mobile Defense");
    expect(titleCase("")).toBe("");
  });

  it("treats a hyphen as a word break and an apostrophe as none", () => {
    expect(titleCase("zariman ten-zero")).toBe("Zariman Ten-Zero");
    expect(titleCase("KAHL'S GARRISON")).toBe("Kahl's Garrison");
  });
});

describe("displayCase", () => {
  it("title cases the parts DE writes in capitals and keeps the others", () => {
    expect(displayCase("ASSASSINATION (FORNAX)")).toBe("Assassination (Fornax)");
    expect(displayCase("Silica (Perita)")).toBe("Silica (Perita)");
    expect(displayCase("MOBILE DEFENSE (Perita)")).toBe("Mobile Defense (Perita)");
    expect(displayCase("Mot (Void)")).toBe("Mot (Void)");
  });
});

describe("foldDiacritics", () => {
  it("strips accents and spells out ligatures", () => {
    expect(foldDiacritics("Systèmes (Schéma) Châssis")).toBe("Systemes (Schema) Chassis");
    expect(foldDiacritics("Cœur Æther Straße")).toBe("Coeur AEther Strasse");
    expect(foldDiacritics("Électrique")).toBe("Electrique");
  });

  it("leaves ASCII and other scripts alone", () => {
    expect(foldDiacritics("Braton Prime Stock")).toBe("Braton Prime Stock");
    expect(foldDiacritics("暴击伤害")).toBe("暴击伤害");
  });
});
