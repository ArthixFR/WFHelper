// Which player owns an in-mission avatar, from EE.log. The host's log carries every
// squad member's hits, so the damage cap card needs this to tell the player's own
// hits from a teammate's:
//
//   Sys [Info]: Logged in ArthixFR
//   Game [Info]: Oxysifyy - new avatar: TennoAvatar12575
//   Sys [Info]: LotusSentinelAvatar SentinelAvatar12555 setting owner player to ArthixFR
//   Sys [Info]: LotusSentinelAvatar SentinelAvatar12555 setting owner Avatar to TennoAvatar12554
//   Sys [Info]: LotusSentinelAvatar with ID 13037 got creator change. OldCreator: NULL, NewCreator: TennoAvatar12554
//
// A companion registered by creator change is only named by its ID; its avatar name
// ends with that ID ("VoidCloneSentinelAvatar13037").

const LOGGED_IN = /Sys \[Info\]: Logged in (\S+)/;
const NEW_AVATAR = /Game \[Info\]: (\S+) - new avatar: (\S+)/;
const NEW_PLAYER = /Sys \[Info\]: (\S+) with ID \d+ .*has new player: (\S+)/;
const OWNER_PLAYER = /LotusSentinelAvatar (\S+) setting owner player to (\S+)/;
const OWNER_AVATAR = /LotusSentinelAvatar (\S+) setting owner Avatar to (\S+)/;
const CREATOR_CHANGE = /LotusSentinelAvatar with ID (\d+) got creator change\. .*NewCreator: (\S+)/;
const TRAILING_ID = /(\d+)$/;
// Some lines end a player name with a platform glyph from the Private Use Area.
const NAME_GLYPHS = /[-]/g;

/** Avatars from earlier missions are dropped past this; IDs never repeat in a session. */
const MAX_ENTRIES = 4_000;

/** "Logged in <name>" from the start of a log, for an app started after the game. */
export function loggedInPlayer(text: string): string | null {
  const name = LOGGED_IN.exec(text)?.[1];
  return name ? cleanPlayerName(name) : null;
}

export function cleanPlayerName(raw: string): string {
  return raw.replace(NAME_GLYPHS, "");
}

export function createAvatarOwners() {
  let localPlayer: string | null = null;
  const playerOfAvatar = new Map<string, string>();
  const ownerAvatarOf = new Map<string, string>();
  const creatorById = new Map<string, string>();

  function remember<K, V>(map: Map<K, V>, key: K, value: V): void {
    if (map.size >= MAX_ENTRIES) map.clear();
    map.set(key, value);
  }

  function feedLine(line: string): void {
    // Every ownership line is one of these two kinds.
    if (!line.includes("Sys [Info]: ") && !line.includes("Game [Info]: ")) return;
    const loggedIn = LOGGED_IN.exec(line);
    if (loggedIn) {
      localPlayer = cleanPlayerName(loggedIn[1]);
      return;
    }
    const avatar = NEW_AVATAR.exec(line);
    if (avatar) {
      remember(playerOfAvatar, avatar[2], cleanPlayerName(avatar[1]));
      return;
    }
    const player = NEW_PLAYER.exec(line);
    if (player) {
      remember(playerOfAvatar, player[1], cleanPlayerName(player[2]));
      return;
    }
    const ownerPlayer = OWNER_PLAYER.exec(line);
    if (ownerPlayer) {
      remember(playerOfAvatar, ownerPlayer[1], cleanPlayerName(ownerPlayer[2]));
      return;
    }
    const ownerAvatar = OWNER_AVATAR.exec(line);
    if (ownerAvatar) {
      remember(ownerAvatarOf, ownerAvatar[1], ownerAvatar[2]);
      return;
    }
    const creator = CREATOR_CHANGE.exec(line);
    // A NULL creator is the companion going away; its last owner still holds.
    if (creator && creator[2] !== "NULL") remember(creatorById, creator[1], creator[2]);
  }

  /** The player behind an avatar, a companion's owner included; null when unknown. */
  function ownerOf(avatar: string | null): string | null {
    if (!avatar) return null;
    const direct = playerOfAvatar.get(avatar);
    if (direct) return direct;
    const id = TRAILING_ID.exec(avatar)?.[1];
    const owner = ownerAvatarOf.get(avatar) ?? (id ? creatorById.get(id) : undefined);
    return owner ? (playerOfAvatar.get(owner) ?? null) : null;
  }

  return {
    feedLine,
    ownerOf,
    localPlayer: () => localPlayer,
    setLocalPlayer(name: string | null): void {
      localPlayer ??= name;
    },
  };
}
