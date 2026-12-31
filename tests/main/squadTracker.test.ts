import { describe, expect, it } from "vitest";

import { createSquadTracker } from "../../services/squadTracker";

// Lines as real logs write them, ids shortened.
const login = "17.783 Sys [Info]: Logged in ArthixFR";
const leave = "282.700 Net [Info]: MatchingService::LeaveSquad";
const join = (host: string) =>
  `282.879 Net [Info]: JoinSquadSessionCallback. Session id=6a5f, host name=${host}`;
const add = (name: string, count: number) =>
  `283.063 Net [Info]: AddSquadMember: ${name}, mm=5f1c, squadCount=${count}`;
const remove = (name: string, count: number) =>
  `28199.162 Net [Info]: RemoveSquadMember: ${name} has been removed from the squad , squadCount=${count}`;
const clientLoaded = (node: string) =>
  `3610.066 Sys [Info]: Client loaded {"difficulty":0.5,"name":"${node}"} with MissionInfo:`;
const hostLoading =
  '2791.819 Script [Info]: ThemedSquadOverlay.lua: Host loading {"difficulty":1,"name":"SolNode76"} with MissionInfo: ';

function fed(...lines: string[]) {
  const squad = createSquadTracker();
  for (const line of lines) squad.feedLine(line);
  return squad;
}

describe("squad tracker", () => {
  it("knows the friend who hosts the squad the player joined", () => {
    const squad = fed(login, leave, join("bossip"), add("ArthixFR", 1), add("bossip", 2));
    expect(squad.self()).toBe("ArthixFR");
    expect(squad.has("Bossip")).toBe(true);
    expect(squad.mayHost("bossip")).toBe(true);
    expect(squad.isSelfHost()).toBe(false);
  });

  it("is the host of a squad others join", () => {
    const squad = fed(login, add("ArthixFR", 1), add("bossip", 2), hostLoading);
    expect(squad.has("bossip")).toBe(true);
    expect(squad.isSelfHost()).toBe(true);
    expect(squad.mayHost("bossip")).toBe(false);
  });

  it("empties when the player leaves, and drops who leaves", () => {
    const squad = fed(login, join("bossip"), add("ArthixFR", 1), add("bossip", 2), add("Kai", 3));
    squad.feedLine(remove("Kai", 2));
    expect(squad.has("Kai")).toBe(false);
    squad.feedLine(leave);
    expect(squad.isEmpty()).toBe(true);
    expect(squad.mayHost("bossip")).toBe(false);
  });

  it("follows a host migration to the player", () => {
    const squad = fed(login, join("bossip"), add("ArthixFR", 1), add("bossip", 2), add("Kai", 3));
    squad.feedLine(remove("bossip", 2));
    // Until the game names the next host, whoever is left could be it.
    expect(squad.mayHost("Kai")).toBe(true);
    expect(squad.mayHost("bossip")).toBe(false);
    squad.feedLine("28199.166 Game [Info]: Host migration: local client selected as the new host");
    expect(squad.mayHost("Kai")).toBe(false);
    expect(squad.isSelfHost()).toBe(true);
  });

  it("does not take a relay for a hosted mission, nor its server for the squad's host", () => {
    const squad = fed(login, join("bossip"), add("ArthixFR", 1), add("bossip", 2));
    squad.feedLine('28840.887 Script [Info]: Background.lua: Host loading {"name":"EarthHUB_HUB"}');
    expect(squad.mayHost("bossip")).toBe(true);
    const host = fed(login, add("ArthixFR", 1), add("bossip", 2), clientLoaded("1999Hub_HUB"));
    expect(host.isSelfHost()).toBe(true);
  });

  it("leaves the host open when the join was never read", () => {
    const squad = fed(add("bossip", 2), clientLoaded("SolNode22_Hard"));
    expect(squad.isSelfHost()).toBe(false);
    expect(squad.mayHost("bossip")).toBe(true);
    expect(squad.mayHost("Stranger")).toBe(false);
  });

  it("tells the lines that matter from the rest", () => {
    const squad = createSquadTracker();
    expect(squad.feedLine("1.0 Net [Info]: SetSquadMissionReady(1)")).toBe(false);
    expect(squad.feedLine(add("bossip", 2))).toBe(true);
  });
});
