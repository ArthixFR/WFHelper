import { describe, expect, it } from "vitest";

import { createAvatarOwners, loggedInPlayer } from "../../services/avatarOwners";

// Lines from a real host log: ArthixFR hosting, Oxysifyy joined.
const LINES = [
  "18.489 Sys [Info]: Logged in ArthixFR",
  "31757.010 Sys [Info]: TennoAvatar12554 with ID 12554 [1227002472144] has new player: ArthixFR",
  "31757.012 Game [Info]: ArthixFR - new avatar: TennoAvatar12554",
  "31757.016 Sys [Info]: LotusSentinelAvatar SentinelAvatar12555 setting owner player to ArthixFR",
  "31757.016 Sys [Info]: LotusSentinelAvatar SentinelAvatar12555 setting owner Avatar to TennoAvatar12554",
  "31761.182 Game [Info]: Oxysifyy - new avatar: TennoAvatar12575",
  "31761.186 Sys [Info]: LotusSentinelAvatar KubrowPetAvatar12576 setting owner Avatar to TennoAvatar12575",
  "32145.463 Sys [Info]: LotusSentinelAvatar with ID 13037 got creator change. OldCreator: NULL, NewCreator: TennoAvatar12554",
  "32155.000 Sys [Info]: LotusSentinelAvatar with ID 13037 got creator change. OldCreator: TennoAvatar12554, NewCreator: NULL",
];

function fed() {
  const owners = createAvatarOwners();
  for (const line of LINES) owners.feedLine(line);
  return owners;
}

describe("avatar owners", () => {
  it("names the local player from the login line", () => {
    expect(fed().localPlayer()).toBe("ArthixFR");
    expect(loggedInPlayer(LINES.join("\n"))).toBe("ArthixFR");
  });

  it("finds the player behind warframes and companions", () => {
    const owners = fed();
    expect(owners.ownerOf("TennoAvatar12575")).toBe("Oxysifyy");
    // Its owner line ends the name with a platform glyph.
    expect(owners.ownerOf("SentinelAvatar12555")).toBe("ArthixFR");
    expect(owners.ownerOf("KubrowPetAvatar12576")).toBe("Oxysifyy");
    // Only its ID was logged, and the companion keeps its owner after it goes.
    expect(owners.ownerOf("VoidCloneSentinelAvatar13037")).toBe("ArthixFR");
  });

  it("leaves unknown avatars without an owner", () => {
    const owners = fed();
    expect(owners.ownerOf("AdultOperatorAvatar99")).toBeNull();
    expect(owners.ownerOf(null)).toBeNull();
  });

  it("keeps a login read from the stream over one from the file head", () => {
    const owners = createAvatarOwners();
    owners.feedLine("1.0 Sys [Info]: Logged in Live");
    owners.setLocalPlayer("FromHead");
    expect(owners.localPlayer()).toBe("Live");
  });
});
