// What sharing with friends keeps on disk. The private key is encrypted by the system's
// secure store, or kept in memory only where there is none.

import { randomBytes } from "node:crypto";

import { safeStorage } from "electron";

import { normalizeErrorMessage } from "../config/shared/errors";
import { asRecord } from "../config/shared/objectValidation";
import { isPlayerName, isPublicKeyHex } from "./friendCode";
import { createJsonCache } from "./jsonCache";
import { withScope } from "./logger";

const log = withScope("squadShareStore");

const ENCRYPTED_PREFIX = "enc:v1:";
export const MAX_FRIENDS = 50;

export interface StoredFriend {
  key: string;
  name: string;
  active: boolean;
}

export interface SquadShareConfig {
  enabled: boolean;
  showFriendHits: boolean;
  playerName: string | null;
  /** Hex seed of the private key; null until sharing is first turned on. */
  seed: string | null;
  friends: StoredFriend[];
}

function encryptionAvailable(): boolean {
  try {
    return safeStorage.isEncryptionAvailable();
  } catch {
    return false;
  }
}

function decryptSeed(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith(ENCRYPTED_PREFIX)) return null;
  if (!encryptionAvailable()) return null;
  try {
    const seed = safeStorage.decryptString(
      Buffer.from(value.slice(ENCRYPTED_PREFIX.length), "base64"),
    );
    return isPublicKeyHex(seed) ? seed : null;
  } catch (err) {
    log.warn(`[SquadShare] the private key could not be read: ${normalizeErrorMessage(err)}`);
    return null;
  }
}

function encryptSeed(seed: string | null): string | null {
  if (!seed || !encryptionAvailable()) return null;
  return ENCRYPTED_PREFIX + safeStorage.encryptString(seed).toString("base64");
}

function reviveFriends(raw: unknown): StoredFriend[] {
  if (!Array.isArray(raw)) return [];
  const friends: StoredFriend[] = [];
  for (const entry of raw.slice(0, MAX_FRIENDS)) {
    const friend = asRecord(entry);
    if (!friend || !isPublicKeyHex(friend.key) || !isPlayerName(friend.name)) continue;
    if (friends.some((known) => known.key === friend.key)) continue;
    friends.push({ key: friend.key, name: friend.name, active: friend.active !== false });
  }
  return friends;
}

function revive(parsed: unknown): SquadShareConfig | null {
  const raw = asRecord(parsed);
  if (!raw) return null;
  return {
    enabled: raw.enabled === true,
    showFriendHits: raw.showFriendHits !== false,
    playerName: isPlayerName(raw.playerName) ? raw.playerName : null,
    seed: decryptSeed(raw.seed),
    friends: reviveFriends(raw.friends),
  };
}

const cache = createJsonCache("squad-share.json", revive);

export const squadShareStore = {
  load(): SquadShareConfig {
    return (
      cache.read() ?? {
        enabled: false,
        showFriendHits: true,
        playerName: null,
        seed: null,
        friends: [],
      }
    );
  },
  save(config: SquadShareConfig): void {
    cache.write({ ...config, seed: encryptSeed(config.seed) });
  },
  newSeed: (): string => randomBytes(32).toString("hex"),
  canKeepSeed: encryptionAvailable,
};

export type SquadShareStore = typeof squadShareStore;
