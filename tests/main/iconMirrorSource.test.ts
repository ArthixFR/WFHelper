import { describe, expect, it, vi } from "vitest";

import { iconSourceForMirrorUrl, toIconMirrorUrl } from "../../services/itemDatabase";

const BRYSKO_PATH = "/Lotus/Interface/Icons/StoreIcons/Warframes/Brysko.png";
const BRYSKO = `https://browse.wf${BRYSKO_PATH}`;

vi.mock("../../services/publicExportSource", () => ({
  getOverlay: () => ({
    exports: {},
    images: { "/Lotus/Powersuits/Brysko/Brysko": `${BRYSKO_PATH}!00_hash+A` },
  }),
}));

describe("icon mirror source lookup", () => {
  it("sends a browse.wf icon DE's live manifest knows to DE's own copy", () => {
    const mirrorUrl = toIconMirrorUrl(BRYSKO);
    expect(mirrorUrl).toMatch(/\/icons\/[0-9a-f]{24}\.png$/);
    expect(iconSourceForMirrorUrl(mirrorUrl)).toBe(
      `https://content.warframe.com/PublicExport${BRYSKO_PATH}!00_hash+A`,
    );
  });

  it("falls back to the bundled texture table for icons older than the live overlay", () => {
    const narin = "/Lotus/Interface/Icons/StoreIcons/Warframes/Narin.png";
    expect(iconSourceForMirrorUrl(toIconMirrorUrl(`https://browse.wf${narin}`))).toMatch(
      new RegExp(`^https://content\\.warframe\\.com/PublicExport${narin}!00_`),
    );
  });

  it("keeps the upstream URL when no texture table knows the icon", () => {
    const unknown = "https://browse.wf/Lotus/Interface/Icons/NotATexture.png";
    expect(iconSourceForMirrorUrl(toIconMirrorUrl(unknown))).toBe(unknown);
    const wfcd = "https://cdn.warframestat.us/img/Brysko.png";
    expect(iconSourceForMirrorUrl(toIconMirrorUrl(wfcd))).toBe(wfcd);
  });

  it("answers nothing for a URL the main process never mirrored", () => {
    expect(
      iconSourceForMirrorUrl("https://assets.wfhelper.com/icons/000000000000000000000000.png"),
    ).toBeNull();
    expect(iconSourceForMirrorUrl("https://example.com/a.png")).toBeNull();
    expect(iconSourceForMirrorUrl(42)).toBeNull();
    expect(iconSourceForMirrorUrl(null)).toBeNull();
  });
});
