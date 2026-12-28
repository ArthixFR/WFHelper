import {
  MISSION_STATS_MAX_WAVES,
  type MissionObjective,
  type MissionObjectiveKey,
} from "../config/shared/missionStatsTypes";

export interface RoundSpan {
  index: number;
  start: number;
  end: number;
}

interface RoundLines {
  start: RegExp;
  over: RegExp;
}

// Read from real logs. A host logs named states, a client often only their numbers.
const ROUND_LINES: Readonly<Record<string, RoundLines>> = {
  // State 3 is the round and 4 to 6 its end and the break after it.
  MT_ARTIFACT: {
    start:
      /SentientArtifactMission\.lua: (?:Disruption: State change: ARTIFACT_ROUND\s*$|ModeState = 3 )/,
    over: /SentientArtifactMission\.lua: (?:Disruption: State change: ARTIFACT_ROUND_DONE|ModeState = [4-6] )/,
  },
  // The Circuit's arena is in state 2 while a round is on, and in 3 once it is won.
  MT_ENDLESS_DUVIRI: {
    start: /\.lua: Setting arena state to: 2\b/,
    over: /\.lua: Setting arena state to: 3\b/,
  },
  // A district, from its first deposit box to the last chip.
  MT_RACKET: {
    start: /TauRacketMission\.lua: ModeState = 3 /,
    over: /TauRacketMission\.lua: ModeState = 4 /,
  },
  // A Sanctuary Onslaught zone, from the way out of the portal to the next conduit.
  MT_ENDLESS_EXTERMINATION: {
    start:
      /Received Transmission: \S*DOnslaughtStart|DarkSectors\.lua: onslaught enabling abilities/,
    over: /Received Transmission: \S*DOnslaughtConduitSpawn/,
  },
  // From the antiserum to the end of the clean-up, which takes 20 s.
  MT_PURIFY: {
    start: /PurifyMission\.lua: ModeState = 2 /,
    over: /PurifyMission\.lua: ModeState = 4 /,
  },
};

// The modes whose rotations end on their payout and last as long as the squad takes.
const PAYOUT_ROUND_START: Readonly<Record<string, RegExp>> = {
  MT_ALCHEMY: /EntratiLabAlchemy\.lua: ModeState = 3 /,
  MT_CORRUPTION: /ZarimanCorruptionMission\.lua: ModeState = 3 /,
  MT_ENDLESS_CAPTURE: /InfestedCapture\.lua: ModeState = 3 /,
  MT_EVACUATION: /Received Transmission: \S*EVUnlockedFirstDoor/,
  MT_VOID_CASCADE: /Received Transmission: \S*DZarCasStart/,
};
/** These never pause, so each payout also starts the next rotation. */
const NON_STOP: ReadonlySet<string> = new Set(["MT_EVACUATION", "MT_VOID_CASCADE"]);

const MAYHEM_START = /MayhemMission\.lua: ModeState = MISSION_START/;
const MAYHEM_LEVEL = /MayhemMission\.lua: Reached danger level (\d+)/;

// Perita's defense runs in rounds that end once the flower is pollinated. The next one
// starts when the reward screen closes, or after it the relic picker of a fissure.
// Of any other defense a client sees no waves, only the reward screens between rotations.
const DEFENSE_START = /Received Transmission: \S*DefenseGameStart/;
const FLORA_SCRIPT = /HMFloraWaveDefend\.lua: /;
const FLORA_FIRST_ROUND = /HMFloraWaveDefend\.lua: ModeState = 20 /;
const FLORA_ROUND_OVER = /Received Transmission: \S*DFloraDefensePollinated/;
const REWARD_CLOSED = /DefenseReward\.lua: DefenseReward::TransitionOut/;
const RELIC_SCREEN_CLOSED = /ProjectionRewardChoice\.lua: Relic reward screen shut down/;

const CONDUITS_IN_ROUND =
  /SentientArtifactMission\.lua: .*Total artifacts complete this round: (\d+)/;
/** Running totals the host logs beside the rounds. */
const TOTALS: Readonly<Record<string, readonly [MissionObjectiveKey, RegExp]>> = {
  MT_VOID_CASCADE: ["exolizers", /ZarimanSurvivalMission\.lua: .*Pillars used increased to: (\d+)/],
  MT_CORRUPTION: ["ruptures", /ZarimanCorruptionMission\.lua: \|\s+Fractures Closed: (\d+)/],
  MT_EVACUATION: ["survivors", /ColonistRescueMission\.lua: .*survivors reached ship, total (\d+)/],
};

/** What a mode counts its rounds in; every other one pays out plain rotations. */
const UNITS: Readonly<Record<string, MissionObjectiveKey>> = {
  MT_ARTIFACT: "rounds",
  MT_ENDLESS_DUVIRI: "rounds",
  MT_PURIFY: "rounds",
  MT_TERRITORY: "rounds",
  MT_RACKET: "districts",
  MT_MAYHEM: "levels",
  MT_ENDLESS_CAPTURE: "legacytes",
  MT_ENDLESS_EXTERMINATION: "zones",
  MT_EXCAVATE: "excavators",
};

/** Follows the rounds of the endless modes, by engine mission type. */
export function createMissionRounds(missionType: string) {
  const spans: RoundSpan[] = [];
  let openSec: number | null = null;
  let flora = false;
  let total = 0;
  /** Conduits of the finished rounds, null when the log names none. */
  let conduits: number | null = null;
  let roundConduits = 0;

  function close(t: number, index = spans.length + 1): void {
    if (openSec === null) return;
    if (spans.length < MISSION_STATS_MAX_WAVES) spans.push({ index, start: openSec, end: t });
    openSec = null;
  }

  function defenseLine(line: string, t: number): void {
    if (FLORA_SCRIPT.test(line)) flora = true;
    if (REWARD_CLOSED.test(line)) openSec = t;
    else if (RELIC_SCREEN_CLOSED.test(line) && openSec !== null) openSec = t;
    else if ((flora ? FLORA_FIRST_ROUND : DEFENSE_START).test(line)) openSec ??= t;
    else if (flora && FLORA_ROUND_OVER.test(line)) close(t);
  }

  function mayhemLine(line: string, t: number): void {
    const level = MAYHEM_LEVEL.exec(line);
    if (level) {
      close(t, Number(level[1]));
      openSec = t;
    } else if (MAYHEM_START.test(line)) {
      openSec ??= t;
    }
  }

  function countLine(line: string): void {
    const running = TOTALS[missionType]?.[1].exec(line);
    if (running) total = Number(running[1]);
    const inRound = missionType === "MT_ARTIFACT" ? CONDUITS_IN_ROUND.exec(line) : null;
    if (!inRound) return;
    // The line can repeat within a round, so only a new round adds to the total.
    conduits = (conduits ?? 0) - roundConduits + Number(inRound[1]);
    roundConduits = Number(inRound[1]);
  }

  function feedLine(line: string, t: number): void {
    countLine(line);
    if (missionType === "MT_DEFENSE") defenseLine(line, t);
    else if (missionType === "MT_MAYHEM") mayhemLine(line, t);
    else if (PAYOUT_ROUND_START[missionType]?.test(line)) openSec ??= t;
    const lines = ROUND_LINES[missionType];
    if (!lines) return;
    if (lines.start.test(line)) {
      openSec ??= t;
      roundConduits = 0;
    } else if (lines.over.test(line)) {
      close(t);
    }
  }

  /** A rotation was paid, the `completed`-th of the mission. */
  function paidOut(completed: number, t: number): void {
    if (!PAYOUT_ROUND_START[missionType] && (missionType !== "MT_DEFENSE" || flora)) return;
    close(t, completed);
    if (NON_STOP.has(missionType)) openSec = t;
  }

  function objectives(payouts: number): MissionObjective[] {
    const done = Math.max(spans[spans.length - 1]?.index ?? 0, payouts);
    const key = flora ? "rounds" : (UNITS[missionType] ?? "rotations");
    const totalKey = TOTALS[missionType]?.[0];
    return [
      ...(done > 0 ? [{ key, count: done }] : []),
      ...(conduits === null ? [] : [{ key: "conduits" as const, count: conduits }]),
      ...(totalKey && total > 0 ? [{ key: totalKey, count: total }] : []),
    ];
  }

  return {
    feedLine,
    paidOut,
    objectives,
    spans: (): readonly RoundSpan[] => spans,
    startedSec: (): number | null => openSec,
  };
}
