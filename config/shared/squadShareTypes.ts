/** Where the direct link to a friend's app stands. */
export type FriendLinkStatus =
  /** Not in the squad, so no link is wanted. */
  | "idle"
  | "connecting"
  | "connected"
  /** Their app is closed or their sharing is off. */
  | "offline"
  /** They have not added this player, or one of the networks lets no direct link through. */
  | "unreachable"
  /** Their app speaks another version of the protocol. */
  | "outdated";

export interface SquadFriendView {
  /** Public key in hex; stable id of the friend. */
  key: string;
  name: string;
  /** Paused friends get nothing and are refused. */
  active: boolean;
  inSquad: boolean;
  status: FriendLinkStatus;
}

export interface SquadShareState {
  enabled: boolean;
  showFriendHits: boolean;
  playerName: string | null;
  /** The code to hand to friends; null while sharing is off or the name is unknown. */
  code: string | null;
  /** False when this system has no secure store: the code then changes at each start. */
  persistable: boolean;
  friends: SquadFriendView[];
}

export type AddFriendError = "invalid" | "own-code" | "known" | "name-taken" | "full";
export type AddFriendResult =
  | { ok: true; name: string; state: SquadShareState }
  | { ok: false; error: AddFriendError };

export type TestFriendResult = "connected" | "offline" | "unreachable" | "outdated";
