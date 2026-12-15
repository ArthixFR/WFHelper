import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setGameLocale } from "../../services/gameLocale";
import { resetLearnedNodeLabelsForTest } from "../../services/learnedNodeLabels";
import {
  englishMissionName,
  learnNodeLabel,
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

describe("learnNodeLabel", () => {
  beforeEach(() => {
    saved.value = null;
    resetLearnedNodeLabelsForTest();
  });

  afterEach(() => {
    setGameLocale("en");
  });

  const mission = (nodeId: string, missionName: string, missionTypeRaw: string) => ({
    nodeId,
    missionName,
    missionTypeRaw,
  });

  it("names a node no table lists from the logged mission name, in English", () => {
    setGameLocale("fr");
    expect(nodeLabel(loadRegionTranslation(), "TauNode103")).toBe("TauNode103");
    expect(learnNodeLabel(mission("TauNode103", "ASSASSINAT (FORNAX)", "MT_ASSASSINATION"))).toBe(
      true,
    );
    expect(nodeLabel(loadRegionTranslation(), "TauNode103")).toBe("Assassination (Fornax)");
    expect(saved.value).toEqual({ TauNode103: "Assassination (Fornax)" });
    expect(learnNodeLabel(mission("TauNode103", "ASSASSINAT (FORNAX)", "MT_ASSASSINATION"))).toBe(
      false,
    );
  });

  it("drops the steel path suffix and names a mode no dictionary translates by its sibling", () => {
    setGameLocale("fr");
    const steelPath = "Chaos (FORNAX) - ROUTE DE L'ACIER";
    expect(learnNodeLabel(mission("TauNode113", steelPath, "MT_MAYHEM"))).toBe(true);
    expect(nodeLabel(loadRegionTranslation(), "TauNode113")).toBe("Mayhem (Fornax)");
  });

  it("replaces a label learned wrong before", () => {
    saved.value = { TauNode113: "Chaos (Fornax) - Route De L'acier" };
    setGameLocale("fr");
    expect(learnNodeLabel(mission("TauNode113", "Chaos (FORNAX)", "MT_MAYHEM"))).toBe(true);
    expect(nodeLabel(loadRegionTranslation(), "TauNode113")).toBe("Mayhem (Fornax)");
  });

  it("refuses the raw localization key some bounties log as their mission name", () => {
    const key = "/Lotus/Language/TauMafiaBounties/Challenge_TauKillBlackRainEnemiesChallenge_Name";
    expect(learnNodeLabel(mission("TauNode121", key, "MT_EXTERMINATION"))).toBe(false);
    expect(nodeLabel(loadRegionTranslation(), "TauNode121")).toBe("TauNode121");
    expect(saved.value).toBeNull();
  });

  it("keeps a learned label across restarts", () => {
    saved.value = { TauNode121: "Racket (Fornax)" };
    expect(nodeLabel(loadRegionTranslation(), "TauNode121")).toBe("Racket (Fornax)");
  });

  it("leaves the nodes a table already names alone", () => {
    expect(learnNodeLabel(mission("SolNode409", "Mot (Void)", "MT_SURVIVAL"))).toBe(false);
    expect(
      learnNodeLabel(mission("TauNode102", "ASSASSINATION (FORNAX)", "MT_ASSASSINATION")),
    ).toBe(false);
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
