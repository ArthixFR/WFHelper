import { describe, expect, it, vi } from "vitest";

import { DAMAGE_CAP, DAMAGE_CAP_EXACT_HITS } from "../../config/shared/damageCapTypes";
import type { CappedHit } from "../../services/damageCapParser";
import {
  createDamageCapTracker,
  reviveDamageCapHistory,
  type DamageCapStore,
} from "../../services/damageCapTracker";

function hit(base: number, sourceType = "/Lotus/Powersuits/Mesa/MesaPrime"): CappedHit {
  return {
    uptime: 1,
    applied: 2147483520,
    base,
    damageType: "DT_EXPLOSION",
    source: "PlayerAvatar1",
    sourceType,
    target: "Enemy1",
  };
}

function memoryStore(): DamageCapStore & { saved: unknown[] } {
  let value: ReturnType<DamageCapStore["read"]> = null;
  const saved: unknown[] = [];
  return {
    saved,
    read: () => value,
    write: (payload) => {
      value = JSON.parse(JSON.stringify(payload));
      saved.push(payload);
    },
  };
}

describe("damage cap tracker", () => {
  it("counts the hits of a mission and keeps its record", () => {
    let t = 1_000;
    const tracker = createDamageCapTracker({
      now: () => t++,
      sourceLabel: (type) => (type.endsWith("MesaPrime") ? "Mesa Prime" : null),
      nodeLabel: (node) => (node === "SolNode25" ? "Hydron (Sedna)" : null),
    });
    tracker.missionStart("Hydron (Sedna)", "SolNode25");
    tracker.hit(hit(3e9));
    tracker.hit(hit(9e10, "/Lotus/Types/Sentinels/SentinelWeapons/SentinelFreezeRayPrimeRifle"));
    const mission = tracker.state().current;
    expect(mission).toMatchObject({ count: 2, maxBase: 9e10, nodeLabel: "Hydron (Sedna)" });
    expect(mission?.hits.map((h) => h.sourceLabel)).toEqual([
      "Freeze Ray Prime Rifle",
      "Mesa Prime",
    ]);
    expect(mission?.hits[0].damageType).toBe("explosion");
  });

  it("stores missions with hits at their end, newest first, and skips empty ones", () => {
    const store = memoryStore();
    const tracker = createDamageCapTracker({ store });
    tracker.missionStart("A", null);
    tracker.hit(hit(3e9));
    tracker.missionEnd();
    tracker.missionStart("B", null);
    tracker.missionEnd();
    tracker.missionStart("C", null);
    tracker.hit(hit(4e9));
    tracker.missionStart("D", null);
    expect(store.saved).toHaveLength(2);
    expect(tracker.state().history.map((m) => m.missionName)).toEqual(["C", "A"]);
    expect(tracker.state().current).toBeNull();
  });

  it("opens a mission for hits seen before any mission start", () => {
    const tracker = createDamageCapTracker();
    tracker.hit(hit(5e9));
    expect(tracker.state().current).toMatchObject({ missionName: null, count: 1 });
  });

  it("fills the node once the mission names it, and tells of the mission once it is saved", () => {
    const onChange = vi.fn();
    const tracker = createDamageCapTracker({ onChange, nodeLabel: () => "Mot (Void)" });
    tracker.missionStart(null, null);
    tracker.hit(hit(5e9));
    tracker.missionNode("SolNode4");
    expect(tracker.state().current).toMatchObject({ node: "SolNode4", nodeLabel: "Mot (Void)" });
    expect(onChange).not.toHaveBeenCalled();
    tracker.missionEnd();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("reloads the history it wrote and rejects malformed entries", () => {
    const store = memoryStore();
    const first = createDamageCapTracker({ store });
    first.missionStart("A", "SolNode25");
    first.hit(hit(3e9));
    first.missionEnd();
    const second = createDamageCapTracker({ store });
    expect(second.state().history).toHaveLength(1);
    expect(second.state().history[0]).toMatchObject({ missionName: "A", count: 1 });

    expect(reviveDamageCapHistory({ version: 99, missions: [] })).toBeNull();
    expect(reviveDamageCapHistory({ version: 1, missions: [{ id: 3 }, null] })?.missions).toEqual(
      [],
    );
  });
});

describe("damage cap tracker owners", () => {
  it("keeps who dealt each hit and reloads it", () => {
    const store = memoryStore();
    const tracker = createDamageCapTracker({ store });
    tracker.missionStart("A", null);
    tracker.hit(hit(3e9), { player: "Oxysifyy", mine: false });
    tracker.hit(hit(4e9), { player: "ArthixFR", mine: true });
    tracker.hit(hit(5e9));
    tracker.missionEnd();
    const reloaded = createDamageCapTracker({ store }).state().history[0];
    expect(reloaded?.hits.map((h) => [h.player, h.mine])).toEqual([
      [null, null],
      ["ArthixFR", true],
      ["Oxysifyy", false],
    ]);
  });
});

describe("damage cap tracker, hits without a real amount", () => {
  it("remembers which hits a teammate's own app sent", () => {
    let saved: ReturnType<DamageCapStore["read"]> = null;
    const store: DamageCapStore = { read: () => saved, write: (next) => (saved = next) };
    const tracker = createDamageCapTracker({ store });
    tracker.missionStart("A", null);
    tracker.hit(hit(3e9), { player: "Oxysifyy", mine: false });
    tracker.hit(hit(4e9), { player: "bossip", mine: false, from: "bossip" });
    tracker.missionEnd();
    const revived = reviveDamageCapHistory(JSON.parse(JSON.stringify(saved)));
    const senders = (history: typeof revived) =>
      history?.missions[0]?.hits.map(({ player, sharedBy }) => [player, sharedBy]);
    expect(senders(revived)).toEqual([
      ["bossip", "bossip"],
      ["Oxysifyy", undefined],
    ]);
    // As the first test versions wrote it.
    const old = JSON.parse(JSON.stringify(saved).replace('"sharedBy":"bossip"', '"shared":true'));
    expect(senders(reviveDamageCapHistory(old))).toEqual(senders(revived));
  });

  it("keeps every hit of a long mission: one row per source without an amount, each of the rest", () => {
    const store = memoryStore();
    let t = 0;
    const tracker = createDamageCapTracker({ store, now: () => t++ });
    tracker.missionStart("A", null);
    const past = { ...hit(0), base: null };
    // A teammate's hits early on, then far more of the player's own.
    for (let i = 0; i < 5; i++)
      tracker.hit(past, { player: "bossip", mine: false, from: "bossip" });
    for (let i = 1; i <= 277; i++) tracker.hit(hit(3e9 + i), { player: "Me", mine: true });
    for (let i = 0; i < 60; i++) tracker.hit(past, { player: "Me", mine: true });
    // The card still gets the latest ones one by one.
    expect(
      tracker
        .current()
        ?.hits.slice(0, 20)
        .every((h) => !h.times),
    ).toBe(true);
    tracker.missionEnd();
    const mission = reviveDamageCapHistory(JSON.parse(JSON.stringify(store.read())))!.missions[0]!;
    expect(mission.count).toBe(342);
    const inexact = mission.hits.filter((h) => !h.exact).map((h) => [h.player, h.times]);
    expect(inexact).toEqual([
      ["Me", 60],
      ["bossip", 5],
    ]);
    const exact = mission.hits.filter((h) => h.exact).map((h) => h.base);
    expect(exact).toHaveLength(277);
    expect(Math.min(...exact)).toBe(3e9 + 1);
  });

  it("counts the weakest amounts as plain capped hits in a mission with far too many", () => {
    const store = memoryStore();
    let t = 0;
    const tracker = createDamageCapTracker({ store, now: () => t++ });
    tracker.missionStart("A", null);
    const extra = 50;
    for (let i = 1; i <= DAMAGE_CAP_EXACT_HITS + extra; i++) tracker.hit(hit(3e9 + i));
    tracker.missionEnd();
    const mission = reviveDamageCapHistory(JSON.parse(JSON.stringify(store.read())))!.missions[0]!;
    const exact = mission.hits.filter((h) => h.exact).map((h) => h.base);
    expect(exact).toHaveLength(DAMAGE_CAP_EXACT_HITS);
    expect(Math.min(...exact)).toBe(3e9 + extra + 1);
    expect(mission.hits.filter((h) => !h.exact)).toMatchObject([
      { base: DAMAGE_CAP, times: extra },
    ]);
  });

  describe("one hit two PCs tell of", () => {
    // From two real logs of one mission: the enemy was alive for the player who hit it and
    // already dead for the host.
    const own = {
      ...hit(0, "NovaPrime"),
      base: null,
      damageType: null,
      target: "InfestedRunner1999Avatar211",
    };
    const hosts = {
      ...hit(1.883e10, "/Lotus/Powersuits/AntiMatter/NovaPrime"),
      damageType: "DT_FIRE",
      target: "InfestedRunner1999Avatar211",
    };
    const theirs = { player: "bossip", mine: false, from: "bossip" };
    const logged = { player: "bossip", mine: false };
    const setup = () => {
      const clock = { t: 1_000 };
      const tracker = createDamageCapTracker({ now: () => clock.t });
      tracker.missionStart("A", null);
      return { tracker, clock };
    };

    it("counts once and has the host's amount, whichever comes first", () => {
      for (const friendFirst of [true, false]) {
        const { tracker, clock } = setup();
        const tell = (fromFriend: boolean) =>
          fromFriend ? tracker.hit(own, theirs) : tracker.hit(hosts, logged);
        tell(friendFirst);
        clock.t += 400;
        const mission = tell(!friendFirst);
        expect(mission).toMatchObject({ count: 1, maxBase: 1.883e10 });
        expect(mission.hits).toHaveLength(1);
        expect(mission.hits[0]).toMatchObject({ base: 1.883e10, exact: true, damageType: "fire" });
      }
    });

    it("pairs one with one: more pellets on the same enemy count on their own", () => {
      const { tracker } = setup();
      tracker.hit(own, theirs);
      for (let i = 0; i < 3; i++) tracker.hit(hosts, logged);
      expect(tracker.current()?.count).toBe(3);
    });

    it("keeps apart another enemy, weapon, player or moment, and one PC's own lines", () => {
      const { tracker, clock } = setup();
      tracker.hit(own, theirs);
      tracker.hit({ ...hosts, target: "InfestedRunner1999Avatar212" }, logged);
      tracker.hit({ ...hosts, sourceType: "/Lotus/Weapons/BioWeapon" }, logged);
      tracker.hit(hosts, { player: "Kai", mine: false });
      tracker.hit(hosts, theirs);
      clock.t += 5_001;
      tracker.hit(hosts, logged);
      expect(tracker.current()?.count).toBe(6);
    });
  });

  it("records them at the cap and marks them as not exact", () => {
    const tracker = createDamageCapTracker();
    tracker.hit({ ...hit(0), base: null });
    tracker.hit(hit(3e9));
    const mission = tracker.state().current;
    expect(mission?.hits.map((h) => [h.base, h.exact])).toEqual([
      [3e9, true],
      [2147483647, false],
    ]);
    expect(mission?.maxBase).toBe(3e9);
  });
});
