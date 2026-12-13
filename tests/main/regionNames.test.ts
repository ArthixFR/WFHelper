import { describe, expect, it } from "vitest";

import { loadRegionTranslation, nodeLabel } from "../../services/regionNames";

describe("nodeLabel", () => {
  it("names a node DE's region table lists", () => {
    expect(nodeLabel(loadRegionTranslation(), "SolNode858")).toBe("Solstice Square (Höllvania)");
  });

  it("names the Temporal Archimedea node DE leaves out of its region table", () => {
    expect(nodeLabel(loadRegionTranslation(), "SolNode860")).toBe(
      "Temporal Archimedea (Höllvania)",
    );
  });

  it("keeps the raw id for a node nothing knows", () => {
    expect(nodeLabel(loadRegionTranslation(), "SolNode99999")).toBe("SolNode99999");
  });
});
