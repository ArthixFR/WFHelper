import {
  MISSION_STATS_MAX_RELICS,
  MISSION_STATS_MAX_WAVES,
  type MissionKillCurve,
  type MissionObjective,
  type MissionRelic,
  type MissionRunStats,
  type MissionWaveStats,
} from "../config/shared/missionStatsTypes";
import { storeItemPath } from "../config/shared/itemPath";
import {
  ABORT_CONFIRMED,
  CLIENT_MISSION_JOIN,
  DEFENSE_REWARD,
  DEFENSE_WAVE,
  EOM_COMMIT,
  MISSION_NAME,
  RAILJACK_NODE,
  RAILJACK_TUNNEL,
  STATE_STARTED,
  SYNC_CONSUMABLES,
} from "./arbiRunParser";
import { createEndlessRotationParser } from "./endlessRotationParser";
import { isFighting, killPaceAt, killsAt, type KillSample, type LiveMission } from "./killPace";
import { createMissionPauses } from "./missionPauses";
import { createMissionRounds, type RoundSpan } from "./missionRounds";
import { createMissionSteps } from "./missionSteps";

const STAMP = /^!?(\d+\.\d+)\s/;
// Counters are read before the new agent joins them. "Ignored" agents (companions,
// turrets, crawlers) never enter Spawned. Flags sit between the two counters:
// "Spawned 7 AutoSpawnEnabled Ignored Ticking 7" where a level fills itself.
const AGENT =
  /OnAgentCreated (\S+) Live (\d+) Spawned (\d+)((?: [A-Za-z]+)*) Ticking \d+ Paused (\d+) IgnoredTicking \d+ MonitoredTicking (\d+) AllyLive (\d+)/;
// Enemies the game flags as ignored although its end screen counts them: rushers,
// crawlers and maggots, wild kubrows and kavats, and the drones that watch over Grineer
// levels or repair the Murmur.
const IGNORED_ENEMY =
  /\/Npc\/(?:Rusher|InfestedMaggot|RepairDrone|[A-Za-z]*Crawler|(?:Kubrow|Catbrow|ForestDrone|CameraDrone|StickyRollingDrone)(?:Agent)?\d)/;
// The guns around a Hive stand until the end, unlike the turrets the squad shoots on its
// way, and would pass for some 25 enemies still alive.
const STANDING_GUN = /\/Npc\/AutoTurretHeavyAgent\d/;
// A spy leaves many cameras and turrets behind, which pass for living enemies too. The log
// does not tell their end from a kill. Taking half of them for standing came within three
// kills of the game in the two missions checked.
const VAULT_GUARD = /\/Npc\/\w*(?:AutoTurret|SecurityCamera)/;
const GUARDS_LEFT = 0.5;
// Boarding a ship in Railjack restarts the counters, with the enemies already aboard.
const COUNTERS_RESTARTED = /PostMigrate MaxPop now \d+ .* numKilled 0 numSpawned (\d+) numLive/;
// An Infested Salvage round is over, with nothing left alive.
const SALVAGE_CLEARED = /PurifyMission\.lua: ModeState = 4 /;
const HOST_TAKEOVER = /FinalizeHostMigration .*NumKilledPreMigrate (\d+)/;
const WAVE_OVER = /WaveDefend\.lua: _SleepBetweenWaves/;
// Mirror defense. A wave ends on the walk to the next spot or on the reward screen,
// with no line for the last kill, so its waves are counted but not timed.
const LOOP_WAVE = /LoopDefend\.lua: Loop Defense wave: (\d+)/;
const LOOP_WAVE_OVER = /LoopDefend\.lua: move to next finished/;
// The voice line once the reactant is in: "Opened" on Perita, "Aftermath" elsewhere.
const RELIC_OPENED = /Received Transmission: \S*DVRC(?:Opened|Aftermath)/;
const RELIC_SCREEN = /VoidProjections: OpenVoidProjectionRewardScreen/;
const RELIC_REWARD = /VoidProjections: local player gets reward (\/Lotus\/\S+)/;
// The arcane that falls out of a Hollvania safe; opening one logs nothing else.
const SAFE_OPENED = /Snapping pickup to ground \(SafeDeposit\w*Pickup\)/;
const SUCCEEDED = /EndOfMatch\.lua: Mission Succeeded/;
const HUB_NODE = /hub/i;

/** The reward screen opens this long after a rotation's last wave is cleared. */
const REWARD_DELAY_SEC = 5;
/** "Mission Succeeded" repeats mid-mission; only one this close to the end counts. */
const SUCCESS_BEFORE_END_SEC = 5;
/** The log clock runs back only when the game restarted. */
const RESTART_SEC = 5;
/** Enough for a line to show the pace without every single burst. */
const CURVE_POINTS = 18;
const BUCKET_STEPS_SEC = [10, 15, 20, 30, 45, 60, 90, 120, 180, 300, 600, 1_200, 3_600];

export interface ParsedMissionStats {
  missionType: string;
  node: string | null;
  stats: MissionRunStats;
}

interface RunState {
  id: number;
  missionType: string;
  node: string | null;
  startSec: number;
  samples: KillSample[];
  /** Spawns so far, the newest agent included. */
  spawned: number;
  /** Ignored enemies so far, which Spawned leaves out. */
  ignoredEnemies: number;
  standingGuns: number;
  /** Cameras and turrets of a spy mission so far. */
  vaultGuards: number;
  /** Kills from before the game restarted its counters, as between two zones. */
  carried: number;
  openWave: { index: number; start: number } | null;
  waves: RoundSpan[];
  rounds: ReturnType<typeof createMissionRounds>;
  steps: ReturnType<typeof createMissionSteps>;
  pauses: ReturnType<typeof createMissionPauses>;
  /** Last wave the squad cleared, those before a late join or takeover included. */
  wavesCleared: number;
  openLoopWave: number | null;
  /** Rotations paid out so far. */
  payouts: number;
  safes: number;
  relics: MissionRelic[];
  relicOpenedAfterSec: number | null;
  lastRelicSec: number | null;
  succeededSec: number | null;
}

export function createMissionStatsParser() {
  let run: RunState | null = null;
  let runs = 0;
  /** A mission began loading, so the next start is a new run and not another zone. */
  let loading = true;
  let sync: { missionType: string; node: string } | null = null;
  /** The host logs its first agents before the mission starts. */
  let hostWhileLoading = false;
  let lastSec = 0;
  const rotations = createEndlessRotationParser();

  function beginLoading(): void {
    loading = true;
    hostWhileLoading = false;
  }

  function addSample(r: RunState, t: number, kills: number): void {
    const last = r.samples[r.samples.length - 1];
    // A paused enemy that leaves the count reads as a kill until it is back.
    r.samples.push({ t: Math.max(t, last?.t ?? t), kills: Math.max(kills, last?.kills ?? 0) });
  }

  function start(missionType: string, t: number): void {
    const node =
      sync?.missionType === missionType && sync.node !== RAILJACK_TUNNEL ? sync.node : null;
    runs += 1;
    run = {
      id: runs,
      missionType,
      node,
      startSec: t,
      samples: hostWhileLoading ? [{ t, kills: 0 }] : [],
      spawned: 0,
      ignoredEnemies: 0,
      standingGuns: 0,
      vaultGuards: 0,
      carried: 0,
      openWave: null,
      waves: [],
      rounds: createMissionRounds(missionType),
      steps: createMissionSteps(missionType),
      pauses: createMissionPauses(),
      wavesCleared: 0,
      openLoopWave: null,
      payouts: 0,
      safes: 0,
      relics: [],
      relicOpenedAfterSec: null,
      lastRelicSec: null,
      succeededSec: null,
    };
    loading = false;
    hostWhileLoading = false;
  }

  function onAgent(match: RegExpExecArray, t: number): void {
    if (!run) {
      hostWhileLoading = true;
      return;
    }
    run.pauses.spawned(t);
    const [live, before, paused, monitored, allies] = [2, 3, 5, 6, 7].map((i) => Number(match[i]));
    // Nothing spawned before the first reading, so it was host from the start.
    if (run.samples.length === 0 && before === 0) addSample(run, run.startSec, 0);
    // A despawned enemy is taken back out of Spawned, so a lower count is no kill and
    // only zero is a restart.
    if (before === 0 && run.spawned > 0) restartCounters(run, 0);
    const counted = Math.max(0, Math.min(live - allies, monitored + paused));
    const ignoredAlive = Math.max(0, live - allies - counted);
    const standing = run.standingGuns + Math.round(run.vaultGuards * GUARDS_LEFT);
    const alive = Math.max(0, counted - standing);
    run.spawned = before;
    addSample(
      run,
      t,
      run.carried + Math.max(0, before - alive) + Math.max(0, run.ignoredEnemies - ignoredAlive),
    );
    if (!match[4].includes("Ignored")) run.spawned += 1;
    else if (IGNORED_ENEMY.test(match[1])) run.ignoredEnemies += 1;
    else if (run.missionType === "MT_INTEL" && VAULT_GUARD.test(match[1])) run.vaultGuards += 1;
    else if (STANDING_GUN.test(match[1])) run.standingGuns += 1;
  }

  function restartCounters(r: RunState, spawned: number): void {
    r.carried = r.samples[r.samples.length - 1]?.kills ?? 0;
    r.spawned = spawned;
    r.ignoredEnemies = 0;
    r.standingGuns = 0;
  }

  /** Nothing is left alive, which settles the kills since the last spawn. */
  function settleKills(r: RunState, t: number): void {
    if (r.samples.length > 0) addSample(r, t, r.carried + r.spawned + r.ignoredEnemies);
  }

  /** A cleared wave leaves nothing alive. */
  function closeWave(r: RunState, t: number): void {
    if (!r.openWave) return;
    const lastSample = r.samples[r.samples.length - 1]?.t ?? 0;
    const end = Math.max(t, r.openWave.start, lastSample);
    settleKills(r, end);
    if (r.waves.length < MISSION_STATS_MAX_WAVES) r.waves.push({ ...r.openWave, end });
    r.wavesCleared = Math.max(r.wavesCleared, r.openWave.index);
    r.openWave = null;
  }

  function closeLoopWave(r: RunState): void {
    if (r.openLoopWave === null) return;
    r.wavesCleared = Math.max(r.wavesCleared, r.openLoopWave);
    r.openLoopWave = null;
  }

  function relicLine(r: RunState, line: string, t: number): void {
    if (RELIC_OPENED.test(line)) {
      r.relicOpenedAfterSec = round1(t - (r.rounds.startedSec() ?? r.lastRelicSec ?? r.startSec));
      return;
    }
    if (RELIC_SCREEN.test(line)) {
      if (r.relics.length < MISSION_STATS_MAX_RELICS) {
        r.relics.push({ item: null, openedAfterSec: r.relicOpenedAfterSec });
      }
      r.relicOpenedAfterSec = null;
      r.lastRelicSec = t;
      return;
    }
    const reward = RELIC_REWARD.exec(line);
    const relic = r.relics[r.relics.length - 1];
    if (reward && relic) relic.item ??= storeItemPath(reward[1]);
  }

  function finish(t: number): ParsedMissionStats | null {
    const r = run;
    run = null;
    beginLoading();
    if (!r || HUB_NODE.test(r.node ?? "")) return null;
    if (r.succeededSec !== null && t - r.succeededSec <= SUCCESS_BEFORE_END_SEC) {
      closeWave(r, r.succeededSec);
    }
    const last = r.samples[r.samples.length - 1];
    const pauses = r.pauses.all().map(({ fromSec, toSec }) => ({
      fromSec: round1(fromSec - r.startSec),
      toSec: round1(Math.min(t, toSec) - r.startSec),
    }));
    return {
      missionType: r.missionType,
      node: r.node,
      stats: {
        durationSec: round1(Math.max(0, t - r.startSec)),
        kills: last ? last.kills : null,
        curve: buildCurve(r),
        waves: (r.wavesCleared > 0 ? r.waves : r.rounds.spans()).map((wave) => waveStats(r, wave)),
        steps: r.steps.steps(),
        objectives: [
          ...objectivesOf(r),
          ...(r.steps.caches() > 0 ? [{ key: "caches" as const, count: r.steps.caches() }] : []),
          ...(r.safes > 0 ? [{ key: "safes" as const, count: r.safes }] : []),
        ],
        // With neither, the relic never opened: too little reactant.
        relics: r.relics.filter((relic) => relic.item !== null || relic.openedAfterSec !== null),
        ...(pauses.length > 0 ? { pauses } : {}),
      },
    };
  }

  /** The ship reached a node. Sent there straight from another mission, the game logs neither
   *  the end of that one nor the start of this. */
  function arriveAt(node: string, t: number): ParsedMissionStats | null {
    const left = loading ? finish(t) : null;
    if (left) start(left.missionType, t);
    if (run) run.node = node;
    return left;
  }

  /** The finished mission on its end line, null on every other. */
  function feedLine(line: string): ParsedMissionStats | null {
    const stamp = STAMP.exec(line);
    if (!stamp) return null;
    const t = Number(stamp[1]);
    if (t < lastSec - RESTART_SEC && STATE_STARTED.test(line)) beginLoading();
    // A host migration repeats earlier lines with their old stamps.
    const replayed = t < lastSec;
    lastSec = STATE_STARTED.test(line) ? t : Math.max(lastSec, t);

    const agent = AGENT.exec(line);
    if (agent) {
      onAgent(agent, t);
      return null;
    }
    if (!replayed || !MISSION_NAME.test(line)) {
      for (const event of rotations.feedLine(line)) {
        if (!run || event.type !== "rotation-complete") continue;
        run.payouts = event.completed;
        run.rounds.paidOut(event.completed, t);
      }
    }
    if (!replayed && (MISSION_NAME.test(line) || CLIENT_MISSION_JOIN.test(line))) {
      // Railjack names the next place before it ends the mission it leaves.
      if (run?.missionType === "MT_RAILJACK") {
        loading = true;
        return null;
      }
      run = null;
      beginLoading();
      return null;
    }
    const synced = SYNC_CONSUMABLES.exec(line);
    if (synced) {
      sync = { missionType: synced[1], node: synced[2] };
      return null;
    }
    const started = STATE_STARTED.exec(line);
    if (started) {
      if (loading || run?.missionType !== started[1]) start(started[1], t);
      return null;
    }
    if (!run) return null;
    if (ABORT_CONFIRMED.test(line) || EOM_COMMIT.test(line)) return finish(t);
    const arrived = run.missionType === "MT_RAILJACK" ? RAILJACK_NODE.exec(line) : null;
    if (arrived) return arriveAt(arrived[1], t);

    const restarted = COUNTERS_RESTARTED.exec(line);
    if (restarted) restartCounters(run, Number(restarted[1]));
    else if (run.missionType === "MT_PURIFY" && SALVAGE_CLEARED.test(line)) settleKills(run, t);
    if (!replayed && SAFE_OPENED.test(line)) run.safes += 1;
    if (!replayed) run.pauses.feedLine(line, t);
    relicLine(run, line, t);
    run.rounds.feedLine(line, t);
    run.steps.feedLine(line, round1(t - run.startSec));
    // Rounds of the Circuit can be defenses, whose own waves start over at 1 each time.
    if (run.missionType === "MT_ENDLESS_DUVIRI") return null;

    const takeover = HOST_TAKEOVER.exec(line);
    const wave = DEFENSE_WAVE.exec(line);
    const loopWave = LOOP_WAVE.exec(line);
    if (takeover) {
      const kills = Number(takeover[1]);
      if (run.samples.length === 0 && kills > 0) {
        run.spawned = kills;
        addSample(run, t, kills);
      }
    } else if (wave) {
      closeWave(run, t);
      run.openWave = { index: Number(wave[1]), start: t };
    } else if (loopWave) {
      closeLoopWave(run);
      run.openLoopWave = Number(loopWave[1]);
    } else if (LOOP_WAVE_OVER.test(line)) {
      closeLoopWave(run);
    } else if (WAVE_OVER.test(line)) {
      closeWave(run, t);
    } else if (DEFENSE_REWARD.test(line)) {
      closeWave(run, t - REWARD_DELAY_SEC);
      closeLoopWave(run);
    } else if (SUCCEEDED.test(line)) {
      run.succeededSec = t;
    }
    return null;
  }

  /** The mission going on; null between two and in a hub. */
  function live(): LiveMission | null {
    if (!run || HUB_NODE.test(run.node ?? "")) return null;
    return {
      id: run.id,
      missionType: run.missionType,
      pace: killPaceAt(run.samples, run.startSec, lastSec, run.pauses.all()),
      fighting: isFighting(run.missionType, run.steps.inCell()),
    };
  }

  function reset(): void {
    run = null;
    sync = null;
    lastSec = 0;
    rotations.reset();
    beginLoading();
  }

  return { feedLine, live, reset };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function objectivesOf(r: RunState): MissionObjective[] {
  if (r.wavesCleared > 0) return [{ key: "waves", count: r.wavesCleared }];
  const stepped = r.steps.objective();
  if (stepped) return stepped.count > 0 ? [stepped] : [];
  return r.rounds.objectives(r.payouts);
}

function waveStats(r: RunState, wave: RoundSpan): MissionWaveStats {
  // A host migration mid-wave leaves its start without a reading.
  const covered = r.samples.length > 0 && r.samples[0].t <= wave.start;
  return {
    index: wave.index,
    startSec: round1(Math.max(0, wave.start - r.startSec)),
    durationSec: round1(wave.end - wave.start),
    kills: covered ? killsAt(r.samples, wave.end) - killsAt(r.samples, wave.start) : null,
  };
}

function buildCurve(r: RunState): MissionKillCurve | null {
  if (r.samples.length < 2) return null;
  const from = r.samples[0].t;
  const to = r.samples[r.samples.length - 1].t;
  const span = to - from;
  if (span <= 0) return null;
  const bucketSec =
    BUCKET_STEPS_SEC.find((step) => span / step <= CURVE_POINTS) ?? Math.ceil(span / CURVE_POINTS);
  const kills: number[] = [];
  let seen = r.samples[0].kills;
  for (let i = 1; i <= Math.ceil(span / bucketSec); i += 1) {
    const total = killsAt(r.samples, Math.min(to, from + i * bucketSec));
    kills.push(total - seen);
    seen = total;
  }
  return {
    fromSec: round1(Math.max(0, from - r.startSec)),
    toSec: round1(to - r.startSec),
    bucketSec,
    kills,
  };
}
