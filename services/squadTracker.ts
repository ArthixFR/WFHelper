// Who is in the player's squad and who hosts it, from EE.log's file lines:
//
//   JoinSquadSessionCallback. Session id=..., host name=bossip
//   AddSquadMember: bossip, mm=..., squadCount=2
//   RemoveSquadMember: bossip has been removed from the squad , squadCount=1
//   MatchingService::LeaveSquad
//
// The game leaves a squad before it joins another, and lists the player first (count 1).

import { cleanPlayerName, loggedInPlayer } from "./avatarOwners";

const JOINED = /JoinSquadSessionCallback\. Session id=.*, host name=(.+?)\s*$/;
const ADDED = /AddSquadMember: (.+?), mm=.*squadCount=(\d+)/;
const REMOVED = /RemoveSquadMember: (.+?) has been removed from the squad/;
const LEFT = /MatchingService::LeaveSquad/;
const NOW_HOST = /Host migration: local client selected as the new host/;
const HOST_LOADING = /ThemedSquadOverlay\.lua: Host loading \{/;
// Relays have a server of their own, so loading one says nothing about the squad's host.
const CLIENT_LOADED = /Client loaded \{(?!.*"name":"\w+_HUB")/;
/** Cheap test for a line worth the patterns above. */
const RELEVANT = /Squad|Logged in |Host migration|Client loaded/;

type Host = { kind: "self" } | { kind: "unknown" } | { kind: "player"; name: string };

function sameName(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export function isSquadLine(line: string): boolean {
  return RELEVANT.test(line);
}

export function createSquadTracker() {
  let self: string | null = null;
  let members: string[] = [];
  let host: Host = { kind: "self" };

  function reset(): void {
    members = [];
    host = { kind: "self" };
  }

  function add(name: string, count: number): void {
    if (count <= 1) members = [];
    if (!members.some((member) => sameName(member, name))) members.push(name);
  }

  function remove(name: string): void {
    members = members.filter((member) => !sameName(member, name));
    if (host.kind === "player" && sameName(host.name, name)) host = { kind: "unknown" };
  }

  /** True when the line could change who is in the squad or who hosts it. */
  function feedLine(line: string): boolean {
    if (!isSquadLine(line)) return false;
    const login = loggedInPlayer(line);
    const added = ADDED.exec(line);
    const removed = REMOVED.exec(line);
    const joined = JOINED.exec(line);
    if (login) {
      self = login;
      reset();
    } else if (added) add(cleanPlayerName(added[1]), Number(added[2]));
    else if (removed) remove(cleanPlayerName(removed[1]));
    else if (joined) host = { kind: "player", name: cleanPlayerName(joined[1]) };
    else if (LEFT.test(line)) reset();
    else if (NOW_HOST.test(line) || HOST_LOADING.test(line)) host = { kind: "self" };
    // The join was before the first line read here.
    else if (CLIENT_LOADED.test(line) && host.kind === "self") host = { kind: "unknown" };
    else return false;
    return true;
  }

  function has(name: string): boolean {
    return members.some((member) => sameName(member, name));
  }

  return {
    feedLine,
    /** The squad is over; the player's name stays. */
    reset,
    self: () => self,
    has,
    isEmpty: () => members.length === 0,
    /** The player hosts, as far as the log tells. */
    isSelfHost: () => host.kind === "self",
    /** Between two hosts, or after a start mid-squad, any member could be the one. */
    mayHost(name: string): boolean {
      if (host.kind === "player") return sameName(host.name, name);
      return host.kind === "unknown" && has(name);
    },
  };
}
