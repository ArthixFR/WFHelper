import { describe, expect, it } from "vitest";

import { createMissionRounds } from "../../services/missionRounds";

const script = (name: string, text: string) => `Script [Info]: ${name}.lua: ${text}`;
const state = (name: string, value: number | string, kind = "ModeState") =>
  script(name, `ModeState = ${value} (${kind})`);

function run(missionType: string, lines: [number, string][]) {
  const rounds = createMissionRounds(missionType);
  for (const [t, line] of lines) rounds.feedLine(line, t);
  return rounds;
}

const times = (rounds: ReturnType<typeof run>) =>
  rounds.spans().map((span) => [span.index, span.start, span.end]);

describe("mission rounds", () => {
  it("counts the districts of a Racket, which pays every other one", () => {
    const rounds = run("MT_RACKET", [
      [6.6, state("TauRacketMission", 2)],
      [6.6, state("TauRacketMission", 3)],
      [66.5, state("TauRacketMission", 4)],
      [85.4, state("TauRacketMission", 5)],
      [85.4, state("TauRacketMission", 2)],
      [107.9, state("TauRacketMission", 3)],
      [184.5, state("TauRacketMission", 4)],
      [204, state("TauRacketMission", 2)],
    ]);
    rounds.paidOut(1, 204);
    expect(times(rounds)).toEqual([
      [1, 6.6, 66.5],
      [2, 107.9, 184.5],
    ]);
    expect(rounds.objectives(1)).toEqual([{ key: "districts", count: 2 }]);
  });

  it("times each danger level of a Mayhem", () => {
    const rounds = run("MT_MAYHEM", [
      [8.4, state("MayhemMission", "MISSION_START", "TauMission")],
      [41.2, script("MayhemMission", "Reached danger level 1")],
      [41.2, state("MayhemMission", "KILL_HIT_SQUAD", "TauMission")],
      [44.9, state("MayhemMission", "MISSION_START", "TauMission")],
      [102.3, script("MayhemMission", "Reached danger level 2")],
    ]);
    expect(times(rounds)).toEqual([
      [1, 8.4, 41.2],
      [2, 41.2, 102.3],
    ]);
    expect(rounds.objectives(0)).toEqual([{ key: "levels", count: 2 }]);
  });

  it("times a Legacyte from the hunt to its harvest", () => {
    const rounds = run("MT_ENDLESS_CAPTURE", [
      [0.1, state("InfestedCapture", 2)],
      [12.8, state("InfestedCapture", 3)],
      [100.5, state("InfestedCapture", 4)],
    ]);
    rounds.paidOut(1, 121.3);
    rounds.feedLine(state("InfestedCapture", 2), 121.3);
    expect(times(rounds)).toEqual([[1, 12.8, 121.3]]);
    expect(rounds.objectives(1)).toEqual([{ key: "legacytes", count: 1 }]);
  });

  it("counts a Void Flood's ruptures beside its rotations", () => {
    const flood = "ZarimanCorruptionMission";
    const rounds = run("MT_CORRUPTION", [
      [10.9, state(flood, 3)],
      [49.8, script(flood, "|     Fractures Closed: 1")],
      [122.8, state(flood, 4)],
      [122.8, script(flood, "|     Fractures Closed: 3")],
    ]);
    rounds.paidOut(1, 144.2);
    rounds.feedLine(state(flood, 3), 144.2);
    rounds.feedLine(script(flood, "|     Fractures Closed: 4"), 177.5);
    expect(times(rounds)).toEqual([[1, 10.9, 144.2]]);
    expect(rounds.objectives(1)).toEqual([
      { key: "rotations", count: 1 },
      { key: "ruptures", count: 4 },
    ]);
  });

  it("times an Infested Salvage round up to the end of its clean-up", () => {
    const rounds = run("MT_PURIFY", [
      [3.9, state("PurifyMission", 1)],
      [20.6, state("PurifyMission", 2)],
      [150, state("PurifyMission", 3)],
      [170, state("PurifyMission", 4)],
    ]);
    expect(times(rounds)).toEqual([[1, 20.6, 170]]);
    expect(rounds.objectives(0)).toEqual([{ key: "rounds", count: 1 }]);
  });

  it("times an Onslaught zone from the portal to the next conduit", () => {
    const voice = (name: string) =>
      `Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/SanctuaryOnslaught/DOnslaught${name}Smrs`;
    const abilities = (text: string) => script("DarkSectors", `onslaught ${text} abilities for Me`);
    const rounds = run("MT_ENDLESS_EXTERMINATION", [
      [1.5, voice("Start")],
      [164, voice("ConduitSpawn")],
      [164.4, abilities("disabling")],
      [170.4, abilities("enabling")],
      [172, abilities("enabling")],
      [322.1, voice("ConduitSpawn")],
      [337.1, voice("ConduitClose")],
    ]);
    rounds.paidOut(1, 320.4);
    expect(times(rounds)).toEqual([
      [1, 1.5, 164],
      [2, 170.4, 322.1],
    ]);
    expect(rounds.objectives(1)).toEqual([{ key: "zones", count: 2 }]);
  });

  it("times a Defection from payout to payout and counts who got away", () => {
    const saved = (count: number) =>
      script("ColonistRescueMission", `Defection: 1 survivors reached ship, total ${count}`);
    const rounds = run("MT_EVACUATION", [
      [
        26.6,
        "Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/Evacuation/EVUnlockedFirstDoor/DEVUnlockedFirstDoorLotus",
      ],
      [133.8, saved(3)],
      [263.3, saved(6)],
    ]);
    rounds.paidOut(1, 263.3);
    rounds.feedLine(saved(9), 481.1);
    rounds.paidOut(2, 666.2);
    expect(times(rounds)).toEqual([
      [1, 26.6, 263.3],
      [2, 263.3, 666.2],
    ]);
    expect(rounds.objectives(2)).toEqual([
      { key: "rotations", count: 2 },
      { key: "survivors", count: 9 },
    ]);
  });

  it("does not read one mode's lines in another", () => {
    const rounds = run("MT_SURVIVAL", [
      [6.6, state("TauRacketMission", 3)],
      [66.5, state("TauRacketMission", 4)],
      [70, script("MayhemMission", "Reached danger level 1")],
    ]);
    expect(rounds.spans()).toEqual([]);
    expect(rounds.objectives(2)).toEqual([{ key: "rotations", count: 2 }]);
  });
});
