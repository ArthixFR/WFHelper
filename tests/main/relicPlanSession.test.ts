import { beforeEach, describe, expect, it, vi } from "vitest";

import { planPartKey, type RelicPlanPush } from "../../config/shared/relicPlan";
import {
  createRelicPlanSession,
  planFissureOf,
  type PlannedRelic,
} from "../../services/relicPlanSession";

const CHASSIS = "/Lotus/Types/Recipes/WarframeRecipes/LavosPrimeChassisBlueprint";
const BARREL = "/Lotus/Types/Recipes/Weapons/WeaponParts/CedoPrimeBarrel";
const FORMA = "/Lotus/Types/Recipes/Components/FormaBlueprint";
const LIMB = "/Lotus/Types/Recipes/Weapons/WeaponParts/PrimeDaikyuUpperLimb";

const card = (uniqueName: string) => ({ uniqueName, name: uniqueName.split("/").pop() ?? "" });
const relic = (key: string, ...rewards: string[]): PlannedRelic => ({
  key,
  quality: "intact",
  rewards: new Set(rewards.map(planPartKey)),
});

const PLAN: RelicPlanPush = {
  showInGame: true,
  share: false,
  countFriends: false,
  squadSize: 1,
  parts: [
    { uniqueName: CHASSIS, need: 1 },
    { uniqueName: BARREL, need: 1 },
  ],
  excluded: [],
  order: null,
};

let time = 0;
let planned: PlannedRelic[];
const onChange = vi.fn();

function start() {
  const session = createRelicPlanSession({ planned: () => planned, onChange, now: () => time });
  session.setPlan(PLAN);
  return session;
}

beforeEach(() => {
  time = 1_000_000;
  planned = [relic("Lith G14", CHASSIS, FORMA), relic("Axi D6", CHASSIS, BARREL)];
  onChange.mockClear();
});

describe("a reward screen", () => {
  it("takes the selected card at its word", () => {
    const session = start();
    session.onOpened([card(FORMA), card(CHASSIS)], 0);
    expect(session.openings()).toMatchObject([
      { relic: "Lith G14", quality: "intact", picked: FORMA, source: "screen" },
    ]);
  });

  it("takes a wanted part for taken when the selection was not read", () => {
    const session = start();
    session.onOpened([card(FORMA), card(CHASSIS)], null);
    session.onOpened([card(FORMA), card(CHASSIS)], null);
    expect(session.openings().map(({ picked, source }) => [picked, source])).toEqual([
      [CHASSIS, "guess"],
      // One chassis is all the plan asked for.
      [null, "screen"],
    ]);
  });

  it("prefers the part its own relic was opened for", () => {
    const session = start();
    session.onOpened([card(BARREL), card(CHASSIS)], null);
    expect(session.openings()[0].picked).toBe(CHASSIS);
  });

  it("names the relic from what the log says it gave", () => {
    const session = start();
    session.onOwnReward(BARREL);
    session.onOpened([card(BARREL), card(FORMA)], 1);
    expect(session.openings()[0]).toMatchObject({ relic: "Axi D6", picked: FORMA });
    session.onOwnReward(LIMB);
    session.onOpened([card(LIMB), card(CHASSIS)], 1);
    expect(session.openings()[1]).toMatchObject({ relic: null, quality: null, picked: CHASSIS });
  });

  it("forgets an old reward line and names no relic the cards speak against", () => {
    const session = start();
    session.onOwnReward(CHASSIS);
    time += 60_000;
    session.onOpened([card(LIMB)], 0);
    expect(session.openings()[0].relic).toBeNull();
  });

  it("is not followed without a plan", () => {
    const session = createRelicPlanSession({ planned: () => planned, onChange });
    session.onOpened([card(CHASSIS)], 0);
    expect(session.openings()).toEqual([]);
    expect(session.isActive()).toBe(false);
  });
});

describe("corrections", () => {
  it("lets the player name another reward, none, or no opening at all", () => {
    const session = start();
    session.onOpened([card(FORMA), card(CHASSIS)], null);
    const [{ id }] = session.openings();
    session.correct(id, null);
    expect(session.openings()[0]).toMatchObject({ picked: null, source: "player" });
    onChange.mockClear();
    session.correct(99, CHASSIS);
    expect(onChange).not.toHaveBeenCalled();
    session.forget(id);
    expect(session.openings()).toEqual([]);
  });
});

describe("the end of the mission", () => {
  it("corrects a guess with what the mission gave", () => {
    const session = start();
    session.onOpened([card(FORMA), card(CHASSIS)], null);
    session.onOpened([card(BARREL), card(FORMA)], 1);
    session.onMissionEnd();
    session.onMissionRewards([
      { uniqueName: FORMA, count: 1 },
      { uniqueName: BARREL, count: 1 },
    ]);
    expect(session.openings().map(({ picked, source }) => [picked, source])).toEqual([
      [null, "inventory"],
      [BARREL, "inventory"],
    ]);
  });

  it("leaves a mission still running alone", () => {
    const session = start();
    session.onOpened([card(CHASSIS)], 0);
    session.onMissionRewards([]);
    expect(session.openings()[0].picked).toBe(CHASSIS);
  });

  it("hands over to an inventory synced after the mission only", () => {
    const session = start();
    session.onOpened([card(CHASSIS)], 0);
    // Read in the middle of a long run: the rewards are not in it yet.
    session.onInventory(time + 5_000);
    expect(session.openings()).toHaveLength(1);
    time += 600_000;
    session.onMissionEnd();
    session.onInventory(time - 300_000);
    expect(session.openings()).toHaveLength(1);
    session.onInventory(time - 4_000);
    expect(session.openings()).toEqual([]);
  });
});

describe("planFissureOf", () => {
  it("knows the plan's fissures, whatever the case", () => {
    expect(["lith", "AXI", "omnia", "requiem", null].map(planFissureOf)).toEqual([
      "Lith",
      "Axi",
      "Omnia",
      null,
      null,
    ]);
  });
});
