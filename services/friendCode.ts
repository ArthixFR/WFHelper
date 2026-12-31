// The code friends hand each other to share live mission data: a public key and the
// Warframe name it belongs to. All of it is hex, so a chat cannot mangle an underscore
// in the name, and a checksum catches a code cut short.

import { createHash, createPrivateKey, createPublicKey } from "node:crypto";

const PREFIX = "WFH1-";
const KEY_BYTES = 32;
const CHECK_BYTES = 4;
const NAME = /^[\w.-]{1,32}$/;
/** What goes before an ed25519 seed in a PKCS #8 file (RFC 8410). */
const PKCS8_ED25519_HEADER = Buffer.from("302e020100300506032b657004220420", "hex");

interface FriendCode {
  /** Public key in hex. */
  key: string;
  name: string;
}

export function isPlayerName(value: unknown): value is string {
  return typeof value === "string" && NAME.test(value);
}

export function isPublicKeyHex(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function checksum(key: Buffer, name: Buffer): Buffer {
  return createHash("sha256")
    .update(PREFIX)
    .update(key)
    .update(name)
    .digest()
    .subarray(0, CHECK_BYTES);
}

/** The public key of a seed, as hyperdht derives it, without loading its native code. */
export function publicKeyOfSeed(seed: Buffer): string {
  const key = createPrivateKey({
    key: Buffer.concat([PKCS8_ED25519_HEADER, seed]),
    format: "der",
    type: "pkcs8",
  });
  const { x } = createPublicKey(key).export({ format: "jwk" });
  return Buffer.from(x ?? "", "base64url").toString("hex");
}

export function formatFriendCode({ key, name }: FriendCode): string {
  const keyBytes = Buffer.from(key, "hex");
  const nameBytes = Buffer.from(name, "utf8");
  const body = Buffer.concat([keyBytes, checksum(keyBytes, nameBytes), nameBytes]);
  return PREFIX + body.toString("hex");
}

export function parseFriendCode(text: string): FriendCode | null {
  const hex = /^\s*WFH1-([0-9a-f]+)\s*$/i.exec(text)?.[1];
  if (!hex || hex.length % 2 !== 0) return null;
  const body = Buffer.from(hex, "hex");
  const key = body.subarray(0, KEY_BYTES);
  const check = body.subarray(KEY_BYTES, KEY_BYTES + CHECK_BYTES);
  const nameBytes = body.subarray(KEY_BYTES + CHECK_BYTES);
  const name = nameBytes.toString("utf8");
  if (!isPlayerName(name) || !check.equals(checksum(key, nameBytes))) return null;
  return { key: key.toString("hex"), name };
}
