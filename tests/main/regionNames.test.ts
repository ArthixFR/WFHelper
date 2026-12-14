import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setGameLocale } from "../../services/gameLocale";
import { resetLearnedNodeLabelsForTest } from "../../services/learnedNodeLabels";
import {
  englishMissionName,
  learnNodeLabelFromLine,
  loadRegionTranslation,
  nodeLabel,
} from "../../services/regionNames";

const saved = vi.hoisted(() => ({ value: null as Record<string, string> | null }));

vi.mock("../../services/jsonCache", () => ({
  createJsonCache: () => ({
    read: () => saved.value,
    write: (payload: Record<string, string>) => {
      saved.value = payload;
    },
  }),
}));

const cachedName = (name: string, nodeId: string) =>
  `12.345 Script [Info]: ThemedSquadOverlay.lua: Cached mission name=${name} (${nodeId})`;

describe("nodeLabel", () => {
  it("names a node DE's region table lists", () => {
    expect(nodeLabel(loadRegionTranslation(), "SolNode858")).toBe("Solstice Square (Höllvania)");
  });

  it("names the Temporal Archimedea node DE leaves out of its region table", () => {
    expect(nodeLabel(loadRegionTranslation(), "SolNode860")).toBe(
      "Temporal Archimedea (Höllvania)",
    );
  });

  it("names the Tau nodes DE leaves out from @wfcd/items", () => {
    expect(nodeLabel(loadRegionTranslation(), "TauNode102")).toBe("Assassination (Fornax)");
    expect(nodeLabel(loadRegionTranslation(), "TauNode154")).toBe("Silica (Perita)");
  });

  it("keeps the raw id for a node nothing knows", () => {
    expect(nodeLabel(loadRegionTranslation(), "SolNode99999")).toBe("SolNode99999");
  });
});

describe("learnNodeLabelFromLine", () => {
  beforeEach(() => {
    saved.value = null;
    resetLearnedNodeLabelsForTest();
  });

  afterEach(() => {
    setGameLocale("en");
  });

  it("names a node no table lists from the logged mission name, in English", () => {
    setGameLocale("fr");
    expect(nodeLabel(loadRegionTranslation(), "TauNode103")).toBe("TauNode103");
    expect(learnNodeLabelFromLine(cachedName("ASSASSINAT (FORNAX)", "TauNode103"))).toBe(true);
    expect(nodeLabel(loadRegionTranslation(), "TauNode103")).toBe("Assassination (Fornax)");
    expect(saved.value).toEqual({ TauNode103: "Assassination (Fornax)" });
    expect(learnNodeLabelFromLine(cachedName("ASSASSINAT (FORNAX)", "TauNode103"))).toBe(false);
  });

  it("keeps a learned label across restarts", () => {
    saved.value = { TauNode121: "Racket (Fornax)" };
    expect(nodeLabel(loadRegionTranslation(), "TauNode121")).toBe("Racket (Fornax)");
  });

  it("leaves the nodes a table already names alone", () => {
    expect(learnNodeLabelFromLine(cachedName("Mot (Void)", "SolNode409"))).toBe(false);
    expect(learnNodeLabelFromLine(cachedName("ASSASSINATION (FORNAX)", "TauNode102"))).toBe(false);
    expect(learnNodeLabelFromLine("Script [Info]: MapRedux.lua: Confirm sector TauNode103")).toBe(
      false,
    );
    expect(saved.value).toBeNull();
  });
});

describe("englishMissionName", () => {
  afterEach(() => {
    setGameLocale("en");
  });

  it("puts a logged Tau node name back in English, keeping the system name", () => {
    setGameLocale("fr");
    expect(englishMissionName("ASSASSINAT (FORNAX)")).toBe("ASSASSINATION (FORNAX)");
    expect(englishMissionName("Défense Mobile (Perita)")).toBe("MOBILE DEFENSE (Perita)");
  });

  it("returns null when no part has an English counterpart", () => {
    setGameLocale("fr");
    expect(englishMissionName("Olivine (Perita)")).toBeNull();
  });

  it("returns null on an English client", () => {
    expect(englishMissionName("ASSASSINATION (FORNAX)")).toBeNull();
  });
});
