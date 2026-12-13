import { describe, expect, it } from "vitest";

import { RIVEN_STAT_LABEL_TAGS } from "../../../ipc/overlay/rivenStatLocale";
import { SPLICED_RIVEN_TRAITS } from "../../../config/shared/rivenSplicedTraits";
import { statTagToDisplayName } from "../../../config/shared/rivenStatDisplayNames";
import { TAG_TO_WFM_URL_NAME } from "../../../config/shared/wfmRivenVocabulary";
import { localizeRivenStatName, rivenStatLabelKey } from "../../../renderer/riven-stat-labels.js";
import en from "../../../src/i18n/en.json";
import fr from "../../../src/i18n/fr.json";

const english = en as Record<string, string>;
const french = { ...english, ...(fr as Record<string, string>) };
const translateFr = (key: string): string => french[key] ?? key;

// The spelling services/wfmRivenSearch.ts derives from a WFM url_name.
const wfmName = (urlName: string): string =>
  urlName.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());

describe("riven stat labels", () => {
  it("has a message key for every stat name the app produces", () => {
    const names = new Set<string>([
      ...RIVEN_STAT_LABEL_TAGS.map(([name]) => name),
      ...SPLICED_RIVEN_TRAITS,
      ...Object.keys(TAG_TO_WFM_URL_NAME).map((tag) => statTagToDisplayName(tag)),
      statTagToDisplayName("WeaponFireRateMod", true),
    ]);

    expect([...names].filter((name) => !rivenStatLabelKey(name))).toEqual([]);
  });

  it("has a message key for every warframe.market attribute", () => {
    const missing = Object.values(TAG_TO_WFM_URL_NAME)
      .map(wfmName)
      .filter((name) => localizeRivenStatName(name, (key) => `[${key}]`) === name);

    expect(missing).toEqual([]);
  });

  it("only points at keys English defines", () => {
    const names = [...RIVEN_STAT_LABEL_TAGS.map(([name]) => name), ...SPLICED_RIVEN_TRAITS];
    const unknown = names.map(rivenStatLabelKey).filter((key) => key && !(key in english));

    expect(unknown).toEqual([]);
  });

  it("translates each half of a combined warframe.market name", () => {
    expect(localizeRivenStatName("Fire Rate / Attack Speed", translateFr)).toBe(
      "Cadence de Tir / Vitesse d'Attaque",
    );
  });

  it("matches case-insensitively and keeps an unknown name as it came", () => {
    expect(localizeRivenStatName("critical chance", translateFr)).toBe("Chances de Critique");
    expect(localizeRivenStatName("Mystery Stat", translateFr)).toBe("Mystery Stat");
    expect(localizeRivenStatName("", translateFr)).toBe("");
  });
});
