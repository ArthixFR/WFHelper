import { describe, expect, it } from "vitest";

import {
  createDamageCapParser,
  damageTypeKey,
  humanizeSourceType,
  isCappedHit,
  type CappedHit,
} from "../../services/damageCapParser";

// Lines as a real EE.log writes them.
function block(opts: {
  ts?: string;
  target?: string;
  applied: string;
  base: string;
  source?: string;
  type?: string;
  dt?: string;
}): string[] {
  const ts = opts.ts ?? "19903.277";
  return [
    `${ts} Game [Info]: Damaging dead avatar: ${opts.target ?? "OrokinBladeSawmanAvatar3720"}`,
    `${ts} Game [Info]: Has ragdoll: 0`,
    `${ts} Game [Info]: dd.healthDamage=${opts.applied}, instant kill: 0, base amount: ${opts.base} (${opts.base})`,
    `${ts} Game [Info]: Source: ${opts.source ?? "SentinelAvatar3705"}`,
    `${ts} Game [Info]: Source obj type: ${
      opts.type ?? "/Lotus/Types/Sentinels/SentinelPowersuits/NautilusPrimeSentinelPowerSuit"
    }`,
    `${ts} Game [Info]: ${opts.dt ?? "DT_ELECTRICITY"} - dmg pct: 1`,
  ];
}

function feed(lines: string[]): CappedHit[] {
  const parser = createDamageCapParser();
  return lines.map((line) => parser.feedLine(line)).filter((hit): hit is CappedHit => !!hit);
}

describe("damage cap parser", () => {
  it("reads a capped hit with its real damage, source and type", () => {
    const hits = feed(block({ applied: "2147483520", base: "3.44416e+11" }));
    expect(hits).toEqual([
      {
        uptime: 19903.277,
        applied: 2147483520,
        base: 344416000000,
        damageType: "DT_ELECTRICITY",
        source: "SentinelAvatar3705",
        sourceType: "/Lotus/Types/Sentinels/SentinelPowersuits/NautilusPrimeSentinelPowerSuit",
        target: "OrokinBladeSawmanAvatar3720",
      },
    ]);
  });

  it("skips hits under the cap", () => {
    expect(feed(block({ applied: "442984413", base: "4.42985e+08" }))).toEqual([]);
    expect(feed(block({ applied: "956", base: "956.379" }))).toEqual([]);
  });

  it("skips enemy hits", () => {
    const enemy = block({
      applied: "2147483520",
      base: "9e+09",
      source: "LasrianTankInfestedAvatar1406",
      type: "/Lotus/Powersuits/NpcPowersuits/LasrianTankInfestedSuit",
    });
    expect(feed(enemy)).toEqual([]);
  });

  it("reads consecutive blocks and noise between them", () => {
    const lines = [
      ...block({ applied: "2147483520", base: "8.60401e+09", dt: "DT_EXPLOSION" }),
      "19903.277 Sys [Error]: From source SentinelAvatar3705 and object NautilusPrimeSentinelPowerSuit",
      "19903.277 AI [Info]: OnAgentCreated /Npc/RifleLancer82 Live 43",
      ...block({ applied: "2147483520", base: "1.31549e+11", dt: "DT_EXPLOSION" }),
      ...block({ applied: "442984413", base: "4.42985e+08" }),
    ];
    expect(feed(lines).map((hit) => hit.base)).toEqual([8604010000, 131549000000]);
  });

  it("reads a block whose first line is missing (DBWIN without a timestamp)", () => {
    const lines = block({ applied: "2147483520", base: "1.61696e+11" })
      .slice(2)
      .map((line) => line.replace(/^\S+ /, ""));
    const hits = feed(lines);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ uptime: null, target: null, base: 161696000000 });
  });

  it("drops a block cut short by the next one", () => {
    const first = block({ applied: "2147483520", base: "5e+09" }).slice(0, 3);
    const second = block({ applied: "2147483520", base: "7e+09" });
    expect(feed([...first, ...second]).map((hit) => hit.base)).toEqual([7e9]);
  });

  it("flags a hit as capped from either number", () => {
    expect(isCappedHit(2147483520, 2147483520)).toBe(true);
    expect(isCappedHit(100, 3e9)).toBe(true);
    expect(isCappedHit(2e9, 2e9)).toBe(false);
  });
});

describe("damage cap labels", () => {
  it("names unknown sources from their path", () => {
    expect(
      humanizeSourceType("/Lotus/Types/Sentinels/SentinelWeapons/SentinelFreezeRayPrimeRifle"),
    ).toBe("Freeze Ray Prime Rifle");
    expect(
      humanizeSourceType(
        "/Lotus/Types/Sentinels/SentinelPowersuits/NautilusPrimeSentinelPowerSuit",
      ),
    ).toBe("Nautilus Prime");
    expect(humanizeSourceType("/Lotus/Powersuits/Mesa/MesaPrime")).toBe("Mesa Prime");
  });

  it("turns damage types into i18n keys", () => {
    expect(damageTypeKey("DT_EXPLOSION")).toBe("explosion");
    expect(damageTypeKey("DT_RADIANT")).toBe("radiant");
    expect(damageTypeKey(null)).toBeNull();
  });
});

describe("damage cap parser, overflowed damage numbers", () => {
  const overflow = (amount = "-2147419520", ts = "24026.137") => [
    `${ts} Sys [Error]: GOT NEGATIVE AMOUNT DAMAGE IN PROCESS TEXT: ${amount}`,
    `${ts} Sys [Error]: From source VoidCloneSentinelAvatar7085 and object TazronWeapon`,
    `${ts} Sys [Info]: To affected entity InfestedUndazoa1999Avatar7058`,
  ];

  it("reads a hit on a living enemy without its real damage", () => {
    expect(feed(overflow())).toEqual([
      {
        uptime: 24026.137,
        applied: 2147483647,
        base: null,
        damageType: null,
        source: "VoidCloneSentinelAvatar7085",
        sourceType: "TazronWeapon",
        target: "InfestedUndazoa1999Avatar7058",
      },
    ]);
  });

  it("skips small negative amounts, which are not an overflow", () => {
    expect(feed(overflow("-256"))).toEqual([]);
  });

  it("keeps an overflow whose lines have others in between, and the dead block after it", () => {
    const [text, source, target] = overflow();
    const lines = [
      text!,
      "24026.137 Sys [Info]: Resource load completed",
      source!,
      target!,
      ...block({ ts: "24026.152", applied: "2147483520", base: "5e+09" }),
    ];
    expect(feed(lines).map((hit) => hit.base)).toEqual([null, 5e9]);
  });

  it("names short object names from their last segment", () => {
    expect(humanizeSourceType("TazronWeapon")).toBe("Tazron");
  });
});
