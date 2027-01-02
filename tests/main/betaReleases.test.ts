import { describe, expect, it } from "vitest";

import { defaultUpdateChannel, isBetaVersion } from "../../config/shared/updateChannel";
import { pickNewestRelease } from "../../services/betaReleases";

const UPDATE_FILE = "latest.yml";

function release(tag: string, patch: Record<string, unknown> = {}) {
  return {
    tag_name: tag,
    name: tag,
    body: `notes of ${tag}`,
    draft: false,
    prerelease: tag.includes("-beta."),
    assets: [{ name: UPDATE_FILE }, { name: "WFHelper-Setup.exe" }],
    ...patch,
  };
}

const newestTag = (...releases: unknown[]) => pickNewestRelease(releases, UPDATE_FILE)?.tag ?? null;

describe("pickNewestRelease", () => {
  it("prefers a beta of the next version to the current stable release", () => {
    expect(newestTag(release("v2.2.13-fr"), release("v2.2.14-beta.1"))).toBe("v2.2.14-beta.1");
  });

  it("moves beta users on to the stable release the betas led to", () => {
    expect(newestTag(release("v2.2.14-beta.3"), release("v2.2.14-fr"))).toBe("v2.2.14-fr");
  });

  it("orders beta numbers as numbers", () => {
    expect(newestTag(release("v2.2.14-beta.10"), release("v2.2.14-beta.9"))).toBe(
      "v2.2.14-beta.10",
    );
  });

  it("orders by version, not by the position in the list", () => {
    expect(newestTag(release("v2.2.9-fr"), release("v2.2.13-fr"), release("v2.2.12-fr"))).toBe(
      "v2.2.13-fr",
    );
  });

  it("ranks a version without a suffix above its pre-releases", () => {
    expect(newestTag(release("v2.3.0-beta.1"), release("v2.3.0"))).toBe("v2.3.0");
  });

  it("skips drafts, releases without this platform's update file and foreign tags", () => {
    expect(
      newestTag(
        release("v2.2.16-beta.1", { draft: true }),
        release("v2.2.15-beta.1", { assets: [{ name: "latest-linux.yml" }] }),
        release("nightly"),
        release("v9.9.9/../../x"),
        null,
        release("v2.2.13-fr"),
      ),
    ).toBe("v2.2.13-fr");
  });

  it("returns the version, name and notes, and nothing for an unusable answer", () => {
    expect(pickNewestRelease([release("v2.2.14-beta.1", { body: " " })], UPDATE_FILE)).toEqual({
      tag: "v2.2.14-beta.1",
      version: "2.2.14-beta.1",
      name: "v2.2.14-beta.1",
      notes: null,
    });
    expect(pickNewestRelease({ message: "API rate limit exceeded" }, UPDATE_FILE)).toBeNull();
    expect(pickNewestRelease([], UPDATE_FILE)).toBeNull();
  });
});

describe("defaultUpdateChannel", () => {
  it("keeps a hand-installed beta on the beta channel", () => {
    expect(defaultUpdateChannel("2.2.14-beta.1")).toBe("beta");
    expect(defaultUpdateChannel("2.2.13-fr")).toBe("stable");
    expect(defaultUpdateChannel("0.0.0")).toBe("stable");
  });

  it("only takes the tag form the release workflow marks as a pre-release", () => {
    expect(isBetaVersion("v2.2.14-beta.1")).toBe(true);
    expect(isBetaVersion("2.2.14-fr-beta1")).toBe(false);
    expect(isBetaVersion("2.2.14-beta")).toBe(false);
  });
});
