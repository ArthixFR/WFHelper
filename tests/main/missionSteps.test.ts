import { describe, expect, it } from "vitest";

import { createMissionSteps } from "../../services/missionSteps";

const heard = (voice: string) =>
  `Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/${voice}`;
const spy = (text: string) => `Script [Info]: Intel.lua: Spy: ${text}`;
const mobile = (text: string) => `Script [Info]: MobileDefense.lua: Mobile Defense: ${text}`;

function run(missionType: string, lines: [number, string][]) {
  const steps = createMissionSteps(missionType);
  for (const [atSec, line] of lines) steps.feedLine(line, atSec);
  return steps;
}

describe("mission steps", () => {
  it("times the boss fight from the name card to the boss's death", () => {
    const lines: [number, string][] = [
      [53.2, "Sys [Info]: Created /Lotus/Interface/IntroTextB.swf"],
      [99.9, "AI [Info]: Stopping all calls to ResetIntensity until zone change."],
      [100, heard("Dialog/VorRework/DMercMissionSuccess0380Lotus")],
    ];
    expect(run("MT_ASSASSINATION", lines).steps()).toEqual([
      { key: "boss-reached", atSec: 53.2 },
      { key: "boss-killed", atSec: 99.9 },
    ]);
    // A boss without the card gets no fight that would last the whole mission.
    expect(run("MT_ASSASSINATION", lines.slice(1)).steps()).toEqual([]);
  });

  it("times the Twins of Fornax by their arena, which shows no name card", () => {
    const arena = (state: string) =>
      `Script [Info]: SentientTwinArenaScript.lua: \t\tNew Arena State:\t${state}`;
    const steps = run("MT_ASSASSINATION", [
      [75.7, arena("SPAWNING BOSS: INTERIOR PHASE")],
      [130.7, arena("SPAWNING BOSS: EXTERIOR BERSERK PHASE")],
      [154, arena("BOSS DEFEATED")],
      [159, heard("Dialog/FornaxMissions/TwinsAssassinate/DTwinsObjectiveComplete2820Mantanimax")],
    ]);
    expect(steps.steps()).toEqual([
      { key: "boss-reached", atSec: 75.7 },
      { key: "boss-killed", atSec: 154 },
    ]);
  });

  it("times the fight on Perita from its opening scene to the boss's defeat", () => {
    const steps = run("MT_ASSASSINATION", [
      [
        128.4,
        "Sys [Info]: Cinematic /Layer4/Layer10/LotusCinematic0 Start, 1 scene(s), first: /Lotus/Animations/Cinematics/TauHighMoon/Thumper/ThumperBossIntro01_cin.fbx",
      ],
      [270.2, heard("Dialog/PeritaAssassinate/DAssassinateThumperDefeat0820Kigah")],
    ]);
    expect(steps.steps()).toEqual([
      { key: "boss-reached", atSec: 128.4 },
      { key: "boss-killed", atSec: 270.2 },
    ]);
  });

  it("counts the terminals hacked on the way to a Netracell, not its entrance", () => {
    const vault = (text: string) => `Script [Info]: EntratiVoidVaults.lua: ${text}`;
    const steps = run("MT_VAULTS", [
      [15.1, vault("SEARCHING TERMINAL ACTIVATED")],
      [15.1, vault("ModeState = 2 (ModeState)")],
      [45.7, vault("SEARCHING TERMINAL ACTIVATED")],
      [84.9, vault("SEARCHING TERMINAL ACTIVATED")],
      [155.4, vault("ModeState = 3 (ModeState)")],
      [200, vault("ModeState = 4 (ModeState)")],
      [206.9, vault("ModeState = 3 (ModeState)")],
      [380.3, vault("ModeState = 5 (ModeState)")],
    ]);
    expect(steps.steps()).toEqual([
      { key: "cell-reached", atSec: 155.4 },
      { key: "cell-cleared", atSec: 380.3 },
    ]);
    expect(steps.objective()).toEqual({ key: "hacked", count: 2 });
  });

  it("names the vaults that raised the alarm, for the host", () => {
    const steps = run("MT_INTEL", [
      [70.1, spy("Vault 1 data console hacked.")],
      [70.1, heard("Dialog/SpyMission/DSpyRetrieveNoAlarmLotus")],
      [140, spy("Vault 3 alarm triggered.")],
      [157.9, spy("Vault 2 data console hacked.")],
      [157.9, heard("Dialog/SpyMission/DSpyRetrieveNoAlarmLotus")],
      [221.8, spy("Vault 3 data console hacked at 42")],
      [221.8, heard("Dialog/SpyMission/DSpyRetrieveAlarmLotus")],
    ]);
    expect(steps.steps()).toEqual([
      { key: "vault", atSec: 70.1, index: 1 },
      { key: "vault", atSec: 157.9, index: 2 },
      { key: "vault-alarm", atSec: 221.8, index: 3 },
    ]);
    expect(steps.objective()).toEqual({ key: "vaults", count: 3 });
  });

  it("notes when an alarm turns a spy mission into an extermination", () => {
    const steps = run("MT_INTEL", [
      [114.4, spy("Vault 1 alarm triggered.")],
      [116.3, spy("Vault 1 data console hacked at 54")],
      [116.3, spy("Starting exterminate last objective.")],
      [116.3, heard("Dialog/SpyMission/DSpyExterminateLotus")],
    ]);
    expect(steps.steps()).toEqual([
      { key: "vault-alarm", atSec: 116.3, index: 1 },
      { key: "exterminate-started", atSec: 116.3 },
    ]);
    expect(steps.objective()).toEqual({ key: "vaults", count: 1 });
  });

  it("reads the vaults from the voice lines alone, for a client", () => {
    const steps = run("MT_INTEL", [
      [70, heard("Dialog/FornaxMissions/TauSpy/DTauSpyRetrievalNoAlarm1750Mantanimax")],
      [220, heard("Dialog/SpyMission/DSpyRetrieveAlarmLotus")],
    ]);
    expect(steps.steps().map((step) => step.key)).toEqual(["vault", "vault-alarm"]);
  });

  it("splits a mobile defense into the way to each terminal and its defense", () => {
    const voice = (name: string) => heard(`Lotus/MobileDefense/MobileDefense${name}Transmission`);
    const steps = run("MT_MOBILE_DEFENSE", [
      [24.1, voice("HackingProgressStart")],
      [24.1, mobile("Defense stage 1 of 2 started. Time: 80 Health: 5318")],
      [64.9, voice("HackingProgressMiddle")],
      [104.2, mobile("Defense stage 1 of 2 done.")],
      [104.2, voice("HackingProgressEnd")],
      [121.4, mobile("Defense stage 2 of 2 started. Time: 80 Health: 5318")],
      [201.5, mobile("Defense stage 2 of 2 done.")],
      [201.5, voice("CustomMissionComplete")],
    ]);
    expect(steps.steps()).toEqual([
      { key: "terminal-reached", atSec: 24.1, index: 1 },
      { key: "terminal-done", atSec: 104.2, index: 1 },
      { key: "terminal-reached", atSec: 121.4, index: 2 },
      { key: "terminal-done", atSec: 201.5, index: 2 },
    ]);
    expect(steps.objective()).toEqual({ key: "terminals", count: 2 });
  });

  it.each([
    [
      "MT_RESCUE",
      "hostage-freed",
      "Script [Info]: Rescue.lua: Rescue: Hostage found, completing objective.",
    ],
    [
      "MT_RESCUE",
      "hostage-freed",
      heard("Dialog/GenericMissions/RescueHostage/Female/HostageFemFreeTransmission"),
    ],
    ["MT_SABOTAGE", "sabotaged", heard("Dialog/ForestSabotage/DTSInjectionCompleteLotus")],
    ["MT_SABOTAGE", "sabotaged", heard("Lotus/TargetDestroyTransmission")],
    ["MT_EXTERMINATION", "exterminated", heard("Dialog/PeritaExterminate/DExtermComp0140Catulast")],
    ["MT_EXTERMINATION", "exterminated", heard("Lotus/VersionB/DExtermObjCompRetreatLotus")],
  ])("marks the objective of %s once", (type, key, line) => {
    const steps = run(type, [
      [60, line],
      [90, line],
    ]);
    expect(steps.steps()).toEqual([{ key, atSec: 60 }]);
  });

  it("numbers the caches found around a sabotage, for host and client", () => {
    const opened = (index: number) =>
      `Script [Info]: SabotageCaches.lua: Sabotage: Cache ${index} opened.`;
    const voice = (name: string) => heard(`Dialog/GenericMissions/PortalSabotage/${name}Lotus`);
    const steps = run("MT_SABOTAGE", [
      [7.9, voice("DPortalAnnounceCache031")],
      [7.9, "Script [Info]: SabotageCaches.lua: Sabotage: Spawned 3 caches."],
      [45.1, opened(1)],
      [45.1, "Script [Info]: SabotageCaches.lua: Orokin Sabotage: Cache 1 opened in index 3"],
      [48, voice("DPortalCache1200")],
      [69.7, voice("DPortalCache2210")],
      [270.2, heard("Dialog/ForestSabotage/DTSInjectionCompleteLotus")],
      [284.5, opened(3)],
      [285.5, voice("DPortalCachesFound230")],
    ]);
    expect(steps.steps()).toEqual([
      { key: "cache", atSec: 45.1, index: 1 },
      { key: "cache", atSec: 69.7, index: 2 },
      { key: "sabotaged", atSec: 270.2 },
      { key: "cache", atSec: 284.5, index: 3 },
    ]);
    expect(steps.caches()).toBe(3);
  });

  it("numbers the hives, then the caches found on the way out", () => {
    const hive = (kind: string) =>
      `Script [Info]: HiveMission.lua: ${kind} hive destroyed, adding points: 3 x 3.79`;
    const steps = run("MT_HIVE", [
      [23.6, heard("Dialog/GenericMissions/HiveMode/HiveVulnerableLotusTransmission")],
      [24.9, hive("Gas")],
      [66.7, hive("Magnet")],
      [164.6, "Script [Info]: SabotageCaches.lua: Sabotage: Cache 1 opened."],
    ]);
    expect(steps.steps()).toEqual([
      { key: "hive", atSec: 24.9, index: 1 },
      { key: "hive", atSec: 66.7, index: 2 },
      { key: "cache", atSec: 164.6, index: 1 },
    ]);
    expect(steps.objective()).toEqual({ key: "hives", count: 2 });
  });

  it("splits a Proxima mission between space, the derelict and the ship", () => {
    const state = (name: string, value: number) =>
      `Script [Info]: ${name}.lua: Landscape - New State: ${value} for /Lotus/Types/Gameplay/CrewShip`;
    const derelict = "InvestigateDerelictShipEncounter";
    const ship = "RJCorpusCapitalShipEncounter";
    const steps = run("MT_RAILJACK", [
      [26.2, state(ship, 3)],
      [80.2, state(ship, 5)],
      [114.6, state(derelict, 3)],
      [121, state(derelict, 4)],
      [155.2, state(derelict, 5)],
      [155.2, heard("Dialog/RailjackCephalonCorpus/Cy/DCaveCacheRJCephalon")],
      [186.1, state(ship, 6)],
      [186.1, heard("Dialog/RailjackCephalonCorpus/CyPrimaryObjectives/DMExtPreStartRJCephalon")],
      [
        256.6,
        `Script [Info]: ${ship}.lua: Mission complete on the Corpus Capital Ship: Entering Extraction Phase!`,
      ],
    ]);
    expect(steps.steps()).toEqual([
      { key: "ship-opened", atSec: 80.2 },
      { key: "derelict-reached", atSec: 121 },
      { key: "derelict-cache", atSec: 155.2 },
      { key: "ship-boarded", atSec: 186.1 },
      { key: "ship-cleared", atSec: 256.6 },
    ]);
    expect(steps.objective()).toBeNull();
  });

  it("numbers the vaults of a Proxima spy ship, the last of which clears it", () => {
    const ship = "Script [Info]: RJCorpusCapitalShipEncounter.lua: ";
    const steps = run("MT_RAILJACK", [
      [761.2, `${ship}Landscape - New State: 6 for /Lotus/Types/Gameplay/CrewShip`],
      [816, spy("Vault 1 alarm triggered.")],
      [818.9, spy("Vault 1 data console hacked at 53")],
      [889.7, spy("Vault 2 data console hacked.")],
      [943.7, `${ship}Mission complete on the Corpus Capital Ship: Entering Extraction Phase!`],
    ]);
    expect(steps.steps().map((step) => step.key)).toEqual([
      "ship-boarded",
      "vault-alarm",
      "vault",
      "ship-cleared",
    ]);
    expect(steps.objective()).toEqual({ key: "vaults", count: 2 });
    const last = run("MT_RAILJACK", [
      [943.7, spy("Vault 3 data console hacked.")],
      [943.7, `${ship}Mission complete on the Corpus Capital Ship: Entering Extraction Phase!`],
    ]);
    expect(last.steps()).toEqual([{ key: "vault", atSec: 943.7, index: 1 }]);
  });

  it("cuts a Grineer skirmish at its three goals", () => {
    const goal = (name: string) =>
      `Script [Info]: ${name}.lua: Landscape - New State: 10 for /Lotus/Types/Gameplay/CrewShip`;
    const cy = (name: string) => heard(`Dialog/RailJack/CephalonCy/${name}RJCephalon`);
    const steps = run("MT_RAILJACK", [
      [66.7, cy("DSkirmFightersGoalMid")],
      // Said for each crewship.
      [87.9, cy("DCrewShipsGoalComplete")],
      [118.8, cy("DSkirmFightersGoalComplete")],
      [118.8, goal("KillFightersExterminateEncounter")],
      [195.7, goal("KillCrewShipsExterminateObjective")],
      [376.8, cy("DSkirmMissPlatGoalComplete")],
    ]);
    expect(steps.steps()).toEqual([
      { key: "fighters-cleared", atSec: 118.8 },
      { key: "crewships-cleared", atSec: 195.7 },
      { key: "base-destroyed", atSec: 376.8 },
    ]);
  });

  it("does not take a cache for the sabotage, nor a line of another mode", () => {
    const cache = heard("Dialog/GenericMissions/PortalSabotage/DPortalCacheSetComplete031Lotus");
    expect(run("MT_SABOTAGE", [[40, cache]]).steps()).toEqual([]);
    const sabotage = heard("Dialog/ForestSabotage/DTSInjectionCompleteLotus");
    expect(run("MT_SURVIVAL", [[40, sabotage]]).steps()).toEqual([]);
  });
});
