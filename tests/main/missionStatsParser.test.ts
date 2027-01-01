import { describe, expect, it } from "vitest";

import { MISSION_CURVE_MAX_BUCKETS } from "../../config/shared/missionStatsTypes";
import {
  createMissionStatsParser,
  type ParsedMissionStats,
} from "../../services/missionStatsParser";

const at = (t: number, text: string): string => `${t.toFixed(3)} ${text}`;
const mission = (t: number) =>
  at(t, "Script [Info]: ThemedSquadOverlay.lua: Mission name: Pallas (Ceres)");
const sync = (t: number, type: string, node = "SolNode131") =>
  at(t, `Sys [Info]: SyncAutoPopulatedConsumables for mission ${type} with location ${node}`);
const started = (t: number, type: string) =>
  at(t, `Game [Info]: OnStateStarted, mission type=${type}`);
const succeeded = (t: number) => at(t, "Script [Info]: EndOfMatch.lua: Mission Succeeded");
const eom = (t: number) => at(t, "Sys [Info]: EOM missionLocationUnlocked=1");
const abort = (t: number) => at(t, "Script [Info]: TopMenu.lua: Abort: host/no session");
const wave = (t: number, n: number) => at(t, `Script [Info]: WaveDefend.lua: Defense wave: ${n}`);
const waveOver = (t: number) => at(t, "Script [Info]: WaveDefend.lua: _SleepBetweenWaves(6)");
const reward = (t: number) => at(t, "Sys [Info]: Created /Lotus/Interface/DefenseReward.swf");

/** One spawn line; `allies` and one companion are alive on top of the enemies. */
function agent(t: number, spawned: number, enemies: number, allies = 0): string {
  return at(
    t,
    `AI [Info]: OnAgentCreated /Npc/EliteSpacemanAgent1 Live ${enemies + allies + 1} ` +
      `Spawned ${spawned} Ticking ${enemies + allies} Paused 0 IgnoredTicking ${allies} ` +
      `MonitoredTicking ${enemies} AllyLive ${allies} AllyActive ${allies} NeutralActive 0`,
  );
}

const companion = (t: number) =>
  at(
    t,
    "AI [Info]: OnAgentCreated /Npc/KubrowPetAgent0 Live 0 Spawned 0 Ignored Ticking 0 Paused 0 " +
      "IgnoredTicking 0 MonitoredTicking 0 AllyLive 0 AllyActive 0 NeutralActive 0",
  );

function parse(lines: string[]): ParsedMissionStats[] {
  const parser = createMissionStatsParser();
  return lines.map((line) => parser.feedLine(line)).filter((run) => run !== null);
}

const sum = (values: number[] | undefined): number => (values ?? []).reduce((a, b) => a + b, 0);

describe("mission stats parser", () => {
  it("times each wave and counts what it spawned as killed once it is over", () => {
    const [run] = parse([
      mission(90),
      sync(93, "MT_DEFENSE"),
      companion(94),
      started(100, "MT_DEFENSE"),
      waveOver(112),
      wave(118, 1),
      agent(119, 0, 0, 7),
      agent(125, 37, 9, 7),
      waveOver(141),
      wave(147, 2),
      agent(148, 38, 0, 7),
      agent(157, 77, 7, 7),
      succeeded(167),
      eom(167.1),
    ]);
    expect(run).toMatchObject({ missionType: "MT_DEFENSE", node: "SolNode131" });
    expect(run.stats).toMatchObject({ durationSec: 67.1, kills: 78 });
    expect(run.stats.waves).toEqual([
      { index: 1, startSec: 18, durationSec: 23, kills: 38 },
      { index: 2, startSec: 47, durationSec: 20, kills: 40 },
    ]);
    expect(sum(run.stats.curve?.kills)).toBe(78);
  });

  it("ends a rotation's last wave before the reward screen", () => {
    const [run] = parse([
      mission(0),
      started(10, "MT_DEFENSE"),
      wave(20, 3),
      agent(21, 0, 0),
      reward(50),
      waveOver(52),
      eom(60),
    ]);
    expect(run.stats.waves).toEqual([{ index: 3, startSec: 10, durationSec: 25, kills: 1 }]);
  });

  it("leaves out a wave that was aborted", () => {
    const [run] = parse([
      mission(0),
      started(10, "MT_DEFENSE"),
      wave(20, 1),
      agent(21, 0, 0),
      agent(22, 5, 3),
      abort(30),
    ]);
    expect(run.stats.waves).toEqual([]);
    expect(run.stats).toMatchObject({ durationSec: 20, kills: 2 });
  });

  it("leaves out the enemies still alive at the last spawn", () => {
    const [run] = parse([
      mission(0),
      sync(1, "MT_EXTERMINATION"),
      started(10, "MT_EXTERMINATION"),
      agent(11, 0, 0),
      agent(40, 60, 12),
      succeeded(99),
      eom(99.5),
    ]);
    expect(run.stats).toMatchObject({ durationSec: 89.5, kills: 48, waves: [] });
    // Nothing is known past the last spawn, so the curve stops there.
    expect(run.stats.curve).toMatchObject({ fromSec: 0, toSec: 30 });
  });

  it("keeps only the duration of a mission another player hosted", () => {
    const [run] = parse([
      at(0, 'Sys [Info]: Client loaded {"name":"SolNode25"} with MissionInfo:'),
      sync(1, "MT_SURVIVAL", "SolNode25"),
      started(5, "MT_SURVIVAL"),
      eom(605),
    ]);
    expect(run).toEqual({
      missionType: "MT_SURVIVAL",
      node: "SolNode25",
      stats: {
        durationSec: 600,
        kills: null,
        curve: null,
        waves: [],
        steps: [],
        objectives: [],
        relics: [],
      },
    });
  });

  it("reports no kills rather than none known when the host met nobody", () => {
    const [run] = parse([mission(0), companion(2), started(5, "MT_CAPTURE"), eom(65)]);
    expect(run.stats.kills).toBe(0);
  });

  it("takes over the squad's kills at a host migration and starts the curve there", () => {
    const [run] = parse([
      at(0, 'Sys [Info]: Client loaded {"name":"SolNode85"} with MissionInfo:'),
      started(5, "MT_TERRITORY"),
      at(
        505,
        "AI [Info]:  FinalizeHostMigration MaxPop now 18 NumKilledPreMigrate 619 numKilled 619 numSpawned 619 allyFaction ",
      ),
      agent(515, 619, 0),
      agent(565, 680, 7),
      eom(570),
    ]);
    expect(run.stats).toMatchObject({ kills: 673 });
    expect(run.stats.curve?.fromSec).toBe(500);
    expect(sum(run.stats.curve?.kills)).toBe(673 - 619);
  });

  it("adds up the zones of one mission when the game restarts its counters", () => {
    const [run] = parse([
      mission(0),
      started(5, "MT_ENDLESS_EXTERMINATION"),
      agent(6, 0, 0),
      agent(60, 50, 0),
      started(70, "MT_ENDLESS_EXTERMINATION"),
      agent(71, 0, 0),
      agent(120, 30, 0),
      eom(125),
    ]);
    expect(run.stats).toMatchObject({ durationSec: 120, kills: 80 });
  });

  it("does not count enemies the game took away as kills", () => {
    const [run] = parse([
      mission(0),
      started(5, "MT_LANDSCAPE"),
      agent(6, 0, 0),
      agent(200, 97, 21),
      // Leaving for the town: nine enemies vanish, from the live count and from Spawned.
      agent(208, 89, 13),
      eom(212),
    ]);
    expect(run.stats).toMatchObject({ kills: 76 });
  });

  it("does not run a mission that logged no end into the next one", () => {
    const runs = parse([
      mission(0),
      started(5, "MT_SURVIVAL"),
      agent(6, 50, 0),
      mission(300),
      started(310, "MT_SURVIVAL"),
      agent(311, 0, 0),
      eom(400),
    ]);
    expect(runs).toHaveLength(1);
    expect(runs[0].stats).toMatchObject({ durationSec: 90, kills: 0 });
  });

  it("starts over when the game restarted, and ignores a replayed mission name", () => {
    const [first, second] = parse([
      mission(900),
      started(905, "MT_SURVIVAL"),
      started(20, "MT_SURVIVAL"),
      mission(3),
      eom(80),
      mission(100),
      started(110, "MT_SURVIVAL"),
      eom(130),
    ]);
    expect(first.stats.durationSec).toBe(60);
    expect(second.stats.durationSec).toBe(20);
  });

  it("skips hubs and an end without a start", () => {
    expect(parse([eom(1), sync(2, "MT_PVP", "CetusHub"), started(3, "MT_PVP"), abort(60)])).toEqual(
      [],
    );
  });

  it("counts the spawns of a level that fills itself", () => {
    const flagged = (line: string) =>
      line.replace(" Ticking", " AutoSpawnEnabled AutoSpawn Ticking");
    const [run] = parse([
      mission(0),
      companion(1),
      started(5, "MT_EXTERMINATION"),
      flagged(agent(6, 0, 0)),
      flagged(agent(60, 100, 10)),
      companion(61).replace("Spawned 0 ", "Spawned 101 AutoSpawnEnabled "),
      eom(80),
    ]);
    expect(run.stats.kills).toBe(101);
  });

  const heard = (t: number, name: string) =>
    at(t, `Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Lotus/${name}`);

  it("cuts a capture at its steps, the bonus extermination included", () => {
    const [run] = parse([
      at(0, 'Sys [Info]: Client loaded {"name":"SolNode70"} with MissionInfo:'),
      started(10, "MT_CAPTURE"),
      heard(24.6, "Capture/CaptureTargetFoundTransmission"),
      heard(33.9, "ObjectiveCompleteCaptureTransmission"),
      heard(40, "Capture/CaptureTargetFoundTransmission"),
      heard(128, "VersionB/DExtermObjCompRetreatLotus"),
      eom(145),
    ]);
    expect(run.stats.steps).toEqual([
      { key: "target-found", atSec: 14.6 },
      { key: "target-captured", atSec: 23.9 },
      { key: "exterminated", atSec: 118 },
    ]);
  });

  it.each([
    [
      "client",
      ["ModeState = 3 (ModeState)"],
      ["ModeState = 5 (ModeState)", "ModeState = 6 (ModeState)"],
    ],
    [
      "host",
      ["Disruption: State change: ARTIFACT_ROUND"],
      ["Disruption: State change: ARTIFACT_ROUND_DONE"],
    ],
  ])("times disruption rounds as a %s and drops the one left at extraction", (_role, on, off) => {
    const state = (t: number, texts: string[]) =>
      texts.map((text, i) => at(t + i, `Script [Info]: SentientArtifactMission.lua: ${text}`));
    const [run] = parse([
      mission(0),
      started(5, "MT_ARTIFACT"),
      ...state(28, on),
      ...state(147, off),
      ...state(167, on),
      ...state(265, off),
      ...state(285, on),
      succeeded(291),
      eom(291.1),
    ]);
    expect(run.stats.waves).toEqual([
      { index: 1, startSec: 23, durationSec: 119, kills: null },
      { index: 2, startSec: 162, durationSec: 98, kills: null },
    ]);
  });

  const paid = (t: number, script: string) =>
    at(t, `Script [Info]: ${script}.lua: RewardUtilities: Gave reward tier 0`);

  it("gives a mission its stages and counts the ones it has several of", () => {
    const stage = (t: number, text: string) =>
      at(t, `Script [Info]: MobileDefense.lua: Mobile Defense: Defense stage ${text}`);
    const [run] = parse([
      mission(0),
      started(10, "MT_MOBILE_DEFENSE"),
      stage(34.1, "1 of 2 started. Time: 80"),
      stage(114.2, "1 of 2 done."),
      stage(131, "2 of 2 started. Time: 80"),
      abort(150),
    ]);
    expect(run.stats.objectives).toEqual([{ key: "terminals", count: 1 }]);
    expect(run.stats.steps.map((step) => [step.key, step.index, step.atSec])).toEqual([
      ["terminal-reached", 1, 24.1],
      ["terminal-done", 1, 104.2],
      ["terminal-reached", 2, 121],
    ]);
  });

  const objectives = (lines: string[]) => parse(lines)[0].stats.objectives;
  const flora = (t: number, state: number) =>
    at(t, `Script [Info]: HMFloraWaveDefend.lua: ModeState = ${state} (ModeState)`);
  const rewardClosed = (t: number) =>
    at(t, "Script [Info]: DefenseReward.lua: DefenseReward::TransitionOut");
  const relicScreenClosed = (t: number) =>
    at(t, "Script [Info]: ProjectionRewardChoice.lua: Relic reward screen shut down");
  const relicScreen = (t: number, call = "OpenVoidProjectionRewardScreenRMI") =>
    at(t, `Sys [Info]: VoidProjections: ${call}`);
  const relicReward = (t: number, item: string) =>
    at(t, `Sys [Info]: VoidProjections: local player gets reward /Lotus/StoreItems/${item}`);

  it("times a Perita fissure's rounds and what each relic gave", () => {
    const [run] = parse([
      at(
        0,
        'Sys [Info]: Client loaded {"voidTier":"VoidT6","name":"TauNode155"} with MissionInfo:',
      ),
      started(10, "MT_DEFENSE"),
      flora(12, 10),
      flora(26, 20),
      heard(60, "FloraDefense/DFloraDefensePollinate0320Catulast"),
      heard(115, "TauVoidRelics/DVRCOpened0190TheGambler"),
      heard(215, "FloraDefense/DFloraDefensePollinated0370Catulast"),
      flora(222, 30),
      flora(223, 20),
      relicScreen(234),
      relicReward(239, "Types/Recipes/Weapons/WeaponParts/PrimeBowLowerLimb"),
      relicScreenClosed(254),
      reward(254.4),
      rewardClosed(258),
      relicScreenClosed(274),
      heard(358, "TauVoidRelics/DVRCOpened0190TheGambler"),
      heard(468, "FloraDefense/DFloraDefensePollinated0370Catulast"),
      relicScreen(487),
      relicReward(492, "Types/Recipes/WarframeRecipes/CitrinePrimeChassisBlueprint"),
      relicScreenClosed(507),
      reward(508),
      eom(512),
    ]);
    expect(run.stats.waves.map((round) => round.durationSec)).toEqual([189, 194]);
    expect(run.stats.objectives).toEqual([{ key: "rounds", count: 2 }]);
    expect(run.stats.relics).toEqual([
      { item: "/Lotus/Types/Recipes/Weapons/WeaponParts/PrimeBowLowerLimb", openedAfterSec: 89 },
      {
        item: "/Lotus/Types/Recipes/WarframeRecipes/CitrinePrimeChassisBlueprint",
        openedAfterSec: 84,
      },
    ]);
  });

  it("adds up space and ship in Railjack, and ends the mission at its own end line", () => {
    const [run, ...others] = parse([
      mission(0),
      sync(3, "MT_RAILJACK", "CrewBattleNode516"),
      started(5, "MT_RAILJACK"),
      agent(9, 0, 0, 5),
      agent(100, 60, 5, 5),
      agent(181, 61, 0, 5),
      at(
        182,
        "AI [Info]:  MaxPop now 116 NumKilledPreMigrate 0 numKilled 61 numSpawned 62 numLive 1 allyFaction ",
      ),
      at(
        182,
        "AI [Info]:  PostMigrate MaxPop now 116 NumKilledPreMigrate 0 numKilled 0 numSpawned 1 numLive 1 allyFaction ",
      ),
      agent(184, 1, 1, 5),
      agent(260, 111, 4, 5),
      succeeded(270),
      mission(291),
      eom(299),
    ]);
    expect(others).toEqual([]);
    expect(run).toMatchObject({ missionType: "MT_RAILJACK", node: "CrewBattleNode516" });
    // The second count starts with one enemy aboard and ends with 4 alive.
    expect(run.stats).toMatchObject({ durationSec: 294, kills: 61 + 107 });
  });

  it("names the node a Railjack arrives at, not the tunnel it left the dry dock through", () => {
    const [run] = parse([
      mission(0),
      sync(3, "MT_RAILJACK", "CrewShipGenericTunnel"),
      started(5, "MT_RAILJACK"),
      at(9, "Game [Info]: CrewShipMgr - next mission RMI: CrewBattleNode534"),
      mission(290),
      at(291, "Game [Info]: CrewShipMgr - next mission RMI: CrewShipGenericTunnel"),
      eom(299),
    ]);
    expect(run.node).toBe("CrewBattleNode534");
  });

  it("splits two Railjack missions flown in a row, which log one end between them", () => {
    const runs = parse([
      mission(0),
      sync(3, "MT_RAILJACK", "CrewBattleNode516"),
      started(5, "MT_RAILJACK"),
      at(
        14,
        'Script [Info]: HyperSpace.lua: Set DOJO callback. Squad mission={"difficulty":0.6,"name":"CrewBattleNode516"}, countdown: -1',
      ),
      agent(15, 0, 0, 5),
      agent(200, 100, 0, 5),
      mission(280),
      at(280, "Game [Info]: CrewShipMgr - next mission RMI: CrewShipGenericTunnel"),
      at(289, "Game [Info]: CrewShipMgr - next mission RMI: CrewBattleNode536"),
      at(
        300,
        'Script [Info]: HyperSpace.lua: Set DOJO callback. Squad mission={"difficulty":0.8,"name":"CrewBattleNode536"}, countdown: -1',
      ),
      agent(310, 0, 0, 5),
      agent(400, 40, 0, 5),
      mission(500),
      eom(510),
    ]);
    expect(runs).toMatchObject([
      { node: "CrewBattleNode516", stats: { durationSec: 284, kills: 100 } },
      { node: "CrewBattleNode536", stats: { durationSec: 221, kills: 40 } },
    ]);
  });

  it("times a defense's rotations for a client, who sees no waves", () => {
    const voice =
      "Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Lotus/CorpusOutpost/Defense/";
    const closed = (t: number) =>
      at(t, "Script [Info]: DefenseReward.lua: DefenseReward::TransitionOut");
    const lines = [
      mission(0),
      sync(3, "MT_DEFENSE"),
      started(5, "MT_DEFENSE"),
      at(6, `${voice}LotusDefenseGameStartShipTrans`),
      reward(120),
      closed(122),
      reward(236),
      closed(251),
      eom(260),
    ];
    const [client] = parse(lines);
    expect(client.stats.objectives).toEqual([{ key: "rotations", count: 2 }]);
    expect(client.stats.waves).toEqual([
      { index: 1, startSec: 1, durationSec: 114, kills: null },
      { index: 2, startSec: 117, durationSec: 114, kills: null },
    ]);
    // The host has its waves instead.
    const [host] = parse([...lines.slice(0, 4), wave(10, 1), waveOver(40), ...lines.slice(4)]);
    expect(host.stats.waves).toEqual([{ index: 1, startSec: 5, durationSec: 30, kills: null }]);
  });

  it("starts a new Railjack mission when the one before logged no end", () => {
    const runs = parse([
      mission(0),
      started(5, "MT_RAILJACK"),
      agent(9, 0, 0, 5),
      agent(100, 60, 0, 5),
      mission(291),
      started(300, "MT_RAILJACK"),
      agent(310, 0, 0, 5),
      agent(350, 10, 0, 5),
      eom(400),
    ]);
    expect(runs.map((entry) => entry.stats)).toMatchObject([{ durationSec: 100, kills: 10 }]);
  });

  it("does not take the guns around a Hive for enemies still alive", () => {
    const gun = (t: number, live: number) =>
      at(
        t,
        `AI [Info]: OnAgentCreated /Npc/AutoTurretHeavyAgent${live} Live ${live} Spawned 0 Ignored Ticking ${live} ` +
          `Paused 0 IgnoredTicking ${live} MonitoredTicking 0 AllyLive 1 AllyActive 1 NeutralActive 0`,
      );
    const [run] = parse([
      mission(0),
      companion(1),
      started(5, "MT_HIVE"),
      gun(7, 1),
      gun(7, 2),
      gun(7, 3),
      // Three guns and two enemies.
      agent(60, 40, 5),
      eom(100),
    ]);
    expect(run.stats.kills).toBe(38);
  });

  it("takes half of a spy mission's cameras and turrets for still standing", () => {
    const guard = (t: number, name: string, live: number) =>
      at(
        t,
        `AI [Info]: OnAgentCreated /Npc/${name}${live} Live ${live} Spawned 0 Ignored Ticking ${live} ` +
          `Paused 0 IgnoredTicking ${live} MonitoredTicking 0 AllyLive 1 AllyActive 1 NeutralActive 0`,
      );
    const kills = (type: string) => {
      const [run] = parse([
        mission(0),
        companion(1),
        started(5, type),
        guard(7, "SecurityCameraAgent", 1),
        guard(7, "TscSecurityCameraAgent", 2),
        guard(7, "AutoTurretAgent", 3),
        guard(7, "AutoTurretAgent", 4),
        agent(60, 40, 6),
        eom(100),
      ]);
      return run.stats.kills;
    };
    expect(kills("MT_INTEL")).toBe(36);
    expect(kills("MT_RESCUE")).toBe(34);
  });

  it("settles an Infested Salvage's kills at the end of the round", () => {
    const [run] = parse([
      mission(0),
      companion(1),
      started(5, "MT_PURIFY"),
      at(20, "Script [Info]: PurifyMission.lua: ModeState = 2 (ModeState)"),
      agent(20, 0, 0),
      agent(140, 149, 12),
      at(150, "Script [Info]: PurifyMission.lua: ModeState = 3 (ModeState)"),
      at(170, "Script [Info]: PurifyMission.lua: ModeState = 4 (ModeState)"),
      eom(180),
    ]);
    expect(run.stats.kills).toBe(150);
    expect(run.stats.waves).toEqual([{ index: 1, startSec: 15, durationSec: 150, kills: 150 }]);
  });

  it("counts caches in any mission, without cutting it at them", () => {
    const [run] = parse([
      mission(0),
      started(5, "MT_EXTERMINATION"),
      at(40, "Script [Info]: SabotageCaches.lua: Sabotage: Cache 1 opened."),
      at(60, "Script [Info]: SabotageCaches.lua: Sabotage: Cache 2 opened."),
      eom(100),
    ]);
    expect(run.stats.objectives).toEqual([{ key: "caches", count: 2 }]);
    expect(run.stats.steps).toEqual([]);
  });

  it("counts a Hollvania safe after what the mission is about", () => {
    const pickup = (t: number, name: string) =>
      at(t, `Script [Info]: SnapPickupToGround.lua: Snapping pickup to ground (${name})`);
    const voice =
      "Sys [Info]: TRANSMISSION: Received Transmission: /Lotus/Sounds/Dialog/SpyMission/";
    const [run] = parse([
      mission(0),
      started(5, "MT_INTEL"),
      at(40, `${voice}DSpyRetrieveNoAlarmLotus`),
      pickup(50, "ArachnoidCamperPickup"),
      pickup(60, "SafeDepositArcanePickup"),
      eom(100),
    ]);
    expect(run.stats.objectives).toEqual([
      { key: "vaults", count: 1 },
      { key: "safes", count: 1 },
    ]);
  });

  it("keeps a relic's reward when the log has no opening time", () => {
    const [run] = parse([
      mission(0),
      started(5, "MT_CAPTURE"),
      relicScreen(79),
      relicReward(80, "Types/Recipes/Weapons/WeaponParts/AkbroncoPrimeLink"),
      eom(100),
    ]);
    expect(run.stats.relics).toEqual([
      { item: "/Lotus/Types/Recipes/Weapons/WeaponParts/AkbroncoPrimeLink", openedAfterSec: null },
    ]);
  });

  it("knows when a solo fissure's relic opened, though not what it gave", () => {
    const [run] = parse([
      mission(0),
      started(5, "MT_CAPTURE"),
      heard(50.6, "VoidRelics/DVRCAftermathLotus"),
      relicScreen(84.8, "OpenVoidProjectionRewardScreen - PostMigration: 0"),
      eom(84.9),
    ]);
    expect(run.stats.relics).toEqual([{ item: null, openedAfterSec: 45.6 }]);
  });

  it("counts the enemies the game leaves out of its spawn counter, not the pets", () => {
    const ignored = (t: number, name: string, spawned: number, enemies: number, others: number) =>
      at(
        t,
        `AI [Info]: OnAgentCreated /Npc/${name}1 Live ${enemies + others} Spawned ${spawned} ` +
          `Ignored Ticking ${enemies + others} Paused 0 IgnoredTicking ${others} ` +
          `MonitoredTicking ${enemies} AllyLive 0 AllyActive 0 NeutralActive 0`,
      );
    const [run] = parse([
      mission(0),
      started(5, "MT_SURVIVAL"),
      agent(6, 0, 0),
      ignored(20, "RusherAgent", 10, 4, 0),
      ignored(20.1, "RusherAgent", 10, 4, 1),
      ignored(21, "KubrowAgent", 10, 4, 2),
      ignored(22, "VoidCloneCatbrowPetAgent", 10, 4, 3),
      // Six of ten spawned are dead, and two of the three left out.
      ignored(40, "SentinelAgent", 10, 4, 1),
      eom(60),
    ]);
    expect(run.stats.kills).toBe(8);
  });

  it("counts a Void Cascade's exolizers beside its rotations", () => {
    const used = (t: number, count: number) =>
      at(
        t,
        "Script [Info]: ZarimanSurvivalMission.lua: Zariman Survival (Void Cascade): " +
          `Pillars used increased to: ${count}`,
      );
    expect(
      objectives([
        mission(0),
        started(5, "MT_VOID_CASCADE"),
        ...[1, 2, 3, 4].map((count) => used(count * 60, count)),
        paid(240, "SurvivalReward"),
        used(320, 5),
        eom(400),
      ]),
    ).toEqual([
      { key: "rotations", count: 1 },
      { key: "exolizers", count: 5 },
    ]);
  });

  it("counts cleared waves by the game's own number", () => {
    // Host from wave 7 on, after a migration.
    expect(
      objectives([
        mission(0),
        started(5, "MT_DEFENSE"),
        wave(20, 7),
        waveOver(40),
        wave(46, 8),
        reward(75),
        wave(90, 9),
        abort(95),
      ]),
    ).toEqual([{ key: "waves", count: 8 }]);
  });

  it("times the Circuit's rounds, whatever mode each one is", () => {
    const arena = (t: number, script: string, state: number) =>
      at(t, `Script [Info]: ${script}.lua: Setting arena state to: ${state}`);
    const [run] = parse([
      mission(0),
      started(5, "MT_ENDLESS_DUVIRI"),
      arena(152, "ArenaLobby", 2),
      ...[1, 2, 3].flatMap((n) => [wave(130 + n * 50, n), waveOver(170 + n * 50)]),
      arena(320, "WaveDefend", 3),
      arena(326, "DuviriEndless", 4),
      arena(334, "ArenaLobby", 1),
      arena(334.3, "ArenaLobby", 2),
      arena(651, "SurvivalMission", 3),
      arena(665, "ArenaLobby", 2),
      eom(700),
    ]);
    expect(run.stats.objectives).toEqual([{ key: "rounds", count: 2 }]);
    expect(run.stats.waves.map((round) => [round.index, round.durationSec])).toEqual([
      [1, 168],
      [2, 316.7],
    ]);
  });

  const alchemy = (t: number, state: number) =>
    at(t, `Script [Info]: EntratiLabAlchemy.lua: ModeState = ${state} (EntratiLabsAlchemy)`);

  it("times an Alchemy rotation from the empty crucible, without the reward screens", () => {
    const [run] = parse([
      at(0, 'Sys [Info]: Client loaded {"name":"SolNode718"} with MissionInfo:'),
      started(10, "MT_ALCHEMY"),
      alchemy(12.6, 3),
      alchemy(133, 4),
      paid(187.1, "SurvivalReward"),
      alchemy(233.9, 3),
      alchemy(372, 4),
      paid(431.8, "SurvivalReward"),
      alchemy(473, 3),
      eom(480),
    ]);
    expect(run.stats.objectives).toEqual([{ key: "rotations", count: 2 }]);
    expect(run.stats.waves).toEqual([
      { index: 1, startSec: 2.6, durationSec: 174.5, kills: null },
      { index: 2, startSec: 223.9, durationSec: 197.9, kills: null },
    ]);
  });

  it("times a Void Cascade from payout to payout, also for a late joiner", () => {
    const payouts = [236.4, 382.4, 599.7].map((t) => paid(t, "SurvivalReward"));
    const rotations = (start: string[]) =>
      parse([mission(0), started(1, "MT_VOID_CASCADE"), ...start, ...payouts, eom(620)])[0].stats
        .waves;
    const begun = heard(12.6, "ZarimanVoidCascade/DZarCasStart2080Quinn");
    expect(rotations([begun]).map((rotation) => rotation.durationSec)).toEqual([223.8, 146, 217.3]);
    expect(rotations([]).map((rotation) => [rotation.index, rotation.durationSec])).toEqual([
      [2, 146],
      [3, 217.3],
    ]);
  });

  it("leaves out a relic that never opened", () => {
    const [run] = parse([
      mission(0),
      started(5, "MT_VOID_CASCADE"),
      relicScreen(388),
      at(393, "Sys [Info]: VoidProjections: local player gets reward NULL"),
      eom(400),
    ]);
    expect(run.stats.relics).toEqual([]);
  });

  it("counts mirror defense waves on the walk and on the reward screen", () => {
    const loop = (t: number, text: string) => at(t, `Script [Info]: LoopDefend.lua: ${text}`);
    const [run] = parse([
      mission(0),
      started(5, "MT_DEFENSE"),
      loop(16, "Loop Defense wave: 1"),
      loop(196, "move to next finished"),
      loop(197, "Loop Defense wave: 2"),
      reward(359),
      loop(396, "move to next finished"),
      loop(397, "Loop Defense wave: 3"),
      eom(420),
    ]);
    expect(run.stats.objectives).toEqual([{ key: "waves", count: 2 }]);
    expect(run.stats.waves).toEqual([]);
  });

  it("adds up the conduits a disruption host sees, once per round", () => {
    const line = (t: number, text: string) =>
      at(t, `Script [Info]: SentientArtifactMission.lua: Disruption: ${text}`);
    const round = (t: number, conduits: number) => [
      line(t, "State change: ARTIFACT_ROUND"),
      line(t + 90, "State change: ARTIFACT_ROUND_DONE"),
      line(t + 90, `Total artifacts complete this round: ${conduits}`),
      line(t + 91, `Total artifacts complete this round: ${conduits}`),
    ];
    expect(
      objectives([
        mission(0),
        started(5, "MT_ARTIFACT"),
        ...round(20, 4),
        ...round(130, 3),
        eom(300),
      ]),
    ).toEqual([
      { key: "rounds", count: 2 },
      { key: "conduits", count: 7 },
    ]);
  });

  it.each([
    ["MT_SURVIVAL", "rotations", [300, 600].map((t) => paid(t, "SurvivalReward"))],
    ["MT_VOID_CASCADE", "rotations", [300, 600].map((t) => paid(t, "CascadeReward"))],
    ["MT_EXCAVATE", "excavators", [100, 200].map((t) => paid(t, "ExcavationReward"))],
    ["MT_TERRITORY", "rounds", [250, 500].map((t) => reward(t))],
    ["MT_DEFENSE", "rotations", [100, 220].map((t) => reward(t))],
  ])("counts the payouts of %s as %s", (type, key, lines) => {
    expect(objectives([mission(0), started(5, type), ...lines, eom(700)])).toEqual([
      { key, count: 2 },
    ]);
  });

  it("starts the count over with the next mission and ignores the end screen's rewards", () => {
    const runs = parse([
      mission(0),
      started(5, "MT_SURVIVAL"),
      paid(305, "SurvivalReward"),
      eom(400),
      mission(500),
      started(505, "MT_SURVIVAL"),
      paid(560, "EndOfMatch"),
      eom(600),
    ]);
    expect(runs.map((run) => run.stats.objectives)).toEqual([[{ key: "rotations", count: 1 }], []]);
  });

  it("widens the buckets of a long mission instead of adding more", () => {
    const lines = [mission(0), started(0, "MT_SURVIVAL")];
    for (let i = 0; i <= 3_600; i += 5) lines.push(agent(i, i, 0));
    const [run] = parse([...lines, eom(3_605)]);
    expect(run.stats.curve?.bucketSec).toBe(300);
    expect(run.stats.curve?.kills.length).toBeLessThanOrEqual(MISSION_CURVE_MAX_BUCKETS);
    expect(sum(run.stats.curve?.kills)).toBe(3_600);
  });
});

describe("the mission going on", () => {
  function follow(lines: string[]) {
    const parser = createMissionStatsParser();
    for (const line of lines) parser.feedLine(line);
    return parser.live();
  }

  it("has the kills and pace up to the last line read", () => {
    const start = [mission(90), sync(93, "MT_SURVIVAL"), started(100, "MT_SURVIVAL")];
    expect(
      follow([...start, agent(100, 0, 0), agent(130, 60, 10), at(160, "Sys [Info]: x")]),
    ).toEqual({
      id: 1,
      missionType: "MT_SURVIVAL",
      pace: { kills: 50, recentKpm: 100, averageKpm: 50 },
      fighting: true,
    });
    expect(follow(start)).toMatchObject({ pace: null });
  });

  const choice = (t: number, text: string) =>
    at(t, `Script [Info]: ProjectionRewardChoice.lua: ${text}`);
  const opens = (t: number, screen: string) =>
    at(t, `Sys [Info]: Created /Lotus/Interface/${screen}.swf`);
  /** An endless fissure at a steady 120 KPM up to its first relic screen. */
  const fissure = [
    mission(90),
    started(100, "MT_SURVIVAL"),
    ...Array.from({ length: 31 }, (_, i) => agent(100 + i * 2, i * 4, 0)),
  ];
  const picksRelic = [
    choice(160, "Pause countdown done"),
    choice(160.02, "Relic rewards initialized"),
    choice(175.4, "Relic reward screen shut down"),
    opens(175.45, "ThemedProjectionManager"),
    choice(190.5, "Relic rewards initialized"),
  ];

  it("leaves the relic choice of an endless fissure out of the pace", () => {
    const pace = { kills: 120, recentKpm: 120, averageKpm: 120 };
    expect(follow([...fissure, ...picksRelic])?.pace).toEqual(pace);
    // The game runs on from the first spawn, a second before the last screen closes.
    const resumed = [
      ...fissure,
      ...picksRelic,
      agent(194, 120, 0),
      choice(195.5, "Relic reward screen shut down"),
      agent(204, 140, 0),
    ];
    expect(follow(resumed)?.pace).toEqual({ kills: 140, recentKpm: 120, averageKpm: 120 });
    const [run] = parse([...resumed, eom(214)]);
    expect(run.stats).toMatchObject({ durationSec: 114, pauses: [{ fromSec: 60, toSec: 94 }] });
  });

  it("counts the choice to go on between two relic screens of a defense as paused", () => {
    const [run] = parse([
      mission(0),
      started(10, "MT_DEFENSE"),
      choice(100, "Pause countdown done"),
      choice(115, "Relic reward screen shut down"),
      opens(115.5, "DefenseReward"),
      opens(119, "ThemedProjectionManager"),
      choice(135, "Relic reward screen shut down"),
      eom(200),
    ]);
    expect(run.stats.pauses).toEqual([{ fromSec: 90, toSec: 125 }]);
  });

  it("sees no pause in a fissure with a single relic, which runs on behind the screen", () => {
    const [run] = parse([
      mission(0),
      started(10, "MT_CAPTURE"),
      choice(100, "Relic rewards initialized"),
      choice(115, "Relic reward screen shut down"),
      eom(130),
    ]);
    expect(run.stats).not.toHaveProperty("pauses");
  });

  it("ends with the mission, and the next one has its own id", () => {
    const first = [started(10, "MT_SURVIVAL"), agent(20, 0, 0), eom(300)];
    expect(follow(first)).toBeNull();
    expect(follow([...first, mission(320), started(330, "MT_INTEL")])).toMatchObject({
      id: 2,
      fighting: false,
    });
  });

  it("is none in a hub", () => {
    const hub = [sync(5, "MT_LANDSCAPE", "EntratiHub"), started(10, "MT_LANDSCAPE")];
    expect(follow(hub)).toBeNull();
  });

  it("fights in a Netracell from its cell opening to its door's last charge", () => {
    const state = (t: number, n: number) =>
      at(t, `Script [Info]: EntratiVoidVaults.lua: ModeState = ${n} (ModeState)`);
    const lines = [
      started(5, "MT_VAULTS"),
      state(15, 2),
      state(155, 3),
      state(200, 4),
      state(380, 5),
    ];
    expect(lines.map((_, i) => follow(lines.slice(0, i + 1))?.fighting)).toEqual([
      false,
      false,
      true,
      true,
      false,
    ]);
  });
});
