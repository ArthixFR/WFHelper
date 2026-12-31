import DHT from "hyperdht";
import { describe, expect, it } from "vitest";

import { formatFriendCode, parseFriendCode, publicKeyOfSeed } from "../../services/friendCode";

const SEED = Buffer.alloc(32, 7);
const KEY = publicKeyOfSeed(SEED);

describe("friend codes", () => {
  it("derives the key hyperdht will answer to", () => {
    expect(KEY).toBe(DHT.keyPair(SEED).publicKey.toString("hex"));
  });

  it("carries the key and the name, whatever the case or spaces around it", () => {
    const code = formatFriendCode({ key: KEY, name: "Magical_Hawk" });
    expect(code).toMatch(/^WFH1-[0-9a-f]+$/);
    expect(parseFriendCode(`  ${code.toUpperCase()}\n`)).toEqual({
      key: KEY,
      name: "Magical_Hawk",
    });
  });

  it("refuses a code cut short, changed or made of something else", () => {
    const code = formatFriendCode({ key: KEY, name: "bossip" });
    const other = code.endsWith("0") ? "1" : "0";
    for (const text of [
      code.slice(0, -2),
      code.slice(0, -1) + other,
      code.replace("WFH1", "WFH2"),
      "",
      "hello",
      `WFH1-${"00".repeat(20)}`,
    ]) {
      expect(parseFriendCode(text)).toBeNull();
    }
  });

  it("refuses a name the game would not give", () => {
    for (const name of ["", "a b", "<b>", "x".repeat(33)]) {
      expect(parseFriendCode(formatFriendCode({ key: KEY, name }))).toBeNull();
    }
  });
});
