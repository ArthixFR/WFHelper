import { describe, expect, it, vi } from "vitest";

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

  it("fills the node once the mission names it", () => {
    const onChange = vi.fn();
    const tracker = createDamageCapTracker({ onChange, nodeLabel: () => "Mot (Void)" });
    tracker.missionStart(null, null);
    tracker.hit(hit(5e9));
    tracker.missionNode("SolNode4");
    expect(tracker.state().current).toMatchObject({ node: "SolNode4", nodeLabel: "Mot (Void)" });
    expect(onChange).toHaveBeenCalledTimes(2);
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
    tracker.hit(hit(4e9), { player: "bossip", mine: false, shared: true });
    tracker.missionEnd();
    const revived = reviveDamageCapHistory(JSON.parse(JSON.stringify(saved)));
    expect(revived?.missions[0]?.hits.map(({ player, shared }) => [player, shared])).toEqual([
      ["bossip", true],
      ["Oxysifyy", undefined],
    ]);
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
