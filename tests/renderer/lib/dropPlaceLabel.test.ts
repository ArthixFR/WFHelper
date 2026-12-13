import { describe, expect, it } from "vitest";

import { dropPlaceLabel, dropRarityLabel } from "../../../src/lib/dropDisplay";
import type { Translator } from "../../../src/lib/i18n";
import en from "../../../src/i18n/en.json";
import fr from "../../../src/i18n/fr.json";

const french: Record<string, string> = { ...en, ...fr };
const t: Translator = (key, params) =>
  (french[key] ?? key).replace(/\{(\w+)\}/g, (match, name: string) =>
    params && params[name] != null ? String(params[name]) : match,
  );

describe("drop labels", () => {
  it("translates the rarity and keeps a spelling it does not know", () => {
    expect(dropRarityLabel("Uncommon", t)).toBe(fr["overlay.reward.rarity.uncommon"]);
    expect(dropRarityLabel("Legendary", t)).toBe("Légendaire");
    expect(dropRarityLabel("Mythic", t)).toBe("Mythic");
  });

  it("puts the catalogue's words around main's game-language names", () => {
    expect(
      dropPlaceLabel(
        {
          kind: "bounty",
          place: "Level 10 - 30 Orb Vallis Bounty, Rotation B (Final Stage)",
          placeDisplay: "Level 10 - 30 Vallée Orbis Bounty, Rotation B (Final Stage)",
        },
        t,
      ),
    ).toBe("Contrat : Vallée Orbis, Niveau 10-30, Rotation B (Étape finale)");
  });

  it("translates stage lists and enemy level ranges", () => {
    expect(
      dropPlaceLabel(
        {
          kind: "bounty",
          place: "Level 15 - 25 Ghoul Bounty, Rotation A (Stage 2, Stage 3 of 4, and Stage 3 of 5)",
        },
        t,
      ),
    ).toBe("Contrat : Ghoul, Niveau 15-25, Rotation A (Étape 2, Étape 3 sur 4, et Étape 3 sur 5)");
    expect(dropPlaceLabel({ kind: "enemy", place: "Elite Taro Weaver (Level 51 - 100)" }, t)).toBe(
      "Elite Taro Weaver (Niveau 51-100)",
    );
  });

  it("names the sortie in the reader's language", () => {
    expect(dropPlaceLabel({ kind: "sortie", place: "Sortie" }, t)).toBe(
      french["dailies.task.sortie"],
    );
  });
});
