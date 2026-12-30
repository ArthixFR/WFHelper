import type {
  MissionObjective,
  MissionStep,
  MissionStepKey,
} from "../config/shared/missionStatsTypes";

type StepLine = readonly [MissionStepKey, RegExp];

// Voice lines reach host and client alike; script lines are the host's alone.
const EXTERMINATED: StepLine = ["exterminated", /Received Transmission: \S*Exterm(?:Obj)?Comp/];
const SINGLE_STEPS: Readonly<Record<string, readonly StepLine[]>> = {
  MT_CAPTURE: [
    ["target-found", /Received Transmission: \S*CaptureTargetFound/],
    ["target-captured", /Received Transmission: \S*ObjectiveCompleteCapture/],
    // The bonus objective a capture can turn into.
    EXTERMINATED,
  ],
  MT_EXTERMINATION: [EXTERMINATED],
  // What a spy mission can turn into once an alarm rang.
  MT_INTEL: [
    [
      "exterminate-started",
      /Intel\.lua: Spy: Starting exterminate|Received Transmission: \S*DSpyExterminate/,
    ],
    EXTERMINATED,
  ],
  MT_ASSASSINATION: [
    // The card with the boss's name. The Twins of Fornax and Garnet on Perita have none.
    [
      "boss-reached",
      /Created \/Lotus\/Interface\/IntroText|SentientTwinArenaScript\.lua:\s+New Arena State:\s+SPAWNING BOSS|Cinematic \S+ Start, .*\/ThumperBossIntro/,
    ],
    // The first is seen the moment a boss of the origin system dies and in no other mode.
    [
      "boss-killed",
      /Stopping all calls to ResetIntensity|New Arena State:\s+BOSS DEFEATED|Received Transmission: \S*(?:MissionSuccess|ObjectiveCompleteAssassinate|TwinsObjectiveComplete|AssassinateThumperDefeat)/,
    ],
  ],
  MT_RESCUE: [
    [
      "hostage-freed",
      /Rescue\.lua: Rescue: Hostage found|Received Transmission: \S*RescueHostage\/\S*Free/,
    ],
  ],
  // Every tileset has its own voice lines: the Grineer forest, then a reactor.
  MT_SABOTAGE: [
    [
      "sabotaged",
      /Received Transmission: \S*(?:Sabotage\/(?!\S*Cache)\S*Complete|\/TargetDestroyTransmission)/,
    ],
  ],
  // A Corpus Proxima mission changes between space, a derelict with a cache and the ship to
  // take. A Grineer skirmish has three goals, which can end in any order.
  MT_RAILJACK: [
    [
      "derelict-reached",
      /InvestigateDerelictShipEncounter\.lua: Landscape - New State: 4 |Received Transmission: \S*DCaveOnBoardRJ/,
    ],
    [
      "derelict-cache",
      /InvestigateDerelictShipEncounter\.lua: Landscape - New State: 5 |Received Transmission: \S*DCaveCacheRJ/,
    ],
    // Its shield is down once every base around it is.
    [
      "ship-opened",
      /RJCorpusCapitalShipEncounter\.lua: Landscape - New State: 5 |Received Transmission: \S*DGenAllPoiDisabled/,
    ],
    [
      "ship-boarded",
      /RJCorpusCapitalShipEncounter\.lua: Landscape - New State: 6 |Received Transmission: \S*CyPrimaryObjectives\/\w*PreStartRJ/,
    ],
    [
      "ship-cleared",
      /RJCorpusCapitalShipEncounter\.lua: Mission complete on the Corpus Capital Ship/,
    ],
    [
      "fighters-cleared",
      /KillFightersExterminateEncounter\.lua: Landscape - New State: 10 |Received Transmission: \S*DSkirmFightersGoalComplete/,
    ],
    ["crewships-cleared", /KillCrewShipsExterminateObjective\.lua: Landscape - New State: 10 /],
    [
      "base-destroyed",
      /Received Transmission: \S*DSkirm(?!Fighters)\w*GoalComplete|PoiSubObjective\.lua: RAILOBJ - Removing Objective/,
    ],
  ],
  // A Netracell: the kill zone opens, then its door has all the power it needs.
  MT_VAULTS: [
    ["cell-reached", /EntratiVoidVaults\.lua: ModeState = 3 /],
    ["cell-cleared", /EntratiVoidVaults\.lua: ModeState = 5 /],
  ],
};

const VAULT_ALARM = /Intel\.lua: Spy: Vault (\d+) alarm triggered/;
const VAULT_HACKED = /Intel\.lua: Spy: Vault (\d+) data console hacked/;
const VAULT_VOICE = /Received Transmission: \S*SpyRetriev(?:e|al)(No)?Alarm/;
// The voice line has the number of the cache before its own: "DPortalCache2210Lotus".
const CACHE_OPENED =
  /SabotageCaches\.lua: Sabotage: Cache (\d+) opened|Received Transmission: \S*\/DPortalCache(\d)\d/;
/** The missions whose caches are cut out as stages; any other only counts them. */
const CACHE_STAGES: ReadonlySet<string> = new Set(["MT_HIVE", "MT_SABOTAGE"]);
const HIVE_DESTROYED = /HiveMission\.lua: \w+ hive destroyed/;
// The entrance logs the same terminal line before state 2, the way to the cell.
const CELL_SEARCH = /EntratiVoidVaults\.lua: ModeState = 2 /;
const SEARCH_TERMINAL = /EntratiVoidVaults\.lua: SEARCHING TERMINAL ACTIVATED/;
const TERMINAL_STEPS: readonly StepLine[] = [
  [
    "terminal-reached",
    /Mobile Defense: Defense stage \d+ of \d+ started|Received Transmission: \S*MobileDefenseHackingProgressStart/,
  ],
  [
    "terminal-done",
    /Mobile Defense: Defense stage \d+ of \d+ done|Received Transmission: \S*MobileDefense(?:HackingProgressEnd|CustomMissionComplete)/,
  ],
];
/** The host's script line and the voice line for one event come this close together. */
const SAME_EVENT_SEC = 2;
const MAX_STEPS = 40;

/** Follows the objective of the missions that have one to reach, by their engine type. */
export function createMissionSteps(missionType: string) {
  const steps: MissionStep[] = [];
  const alarms = new Set<string>();
  let searching = false;
  let hacked = 0;
  let caches = 0;

  function countOf(keys: readonly MissionStepKey[]): number {
    return steps.filter((step) => keys.includes(step.key)).length;
  }

  function addNumbered(keys: readonly MissionStepKey[], key: MissionStepKey, atSec: number): void {
    const last = steps.filter((step) => keys.includes(step.key)).pop();
    if ((last && atSec - last.atSec < SAME_EVENT_SEC) || steps.length >= MAX_STEPS) return;
    steps.push({ key, atSec, index: countOf(keys) + 1 });
  }

  function vaultLine(line: string, atSec: number): void {
    const alarm = VAULT_ALARM.exec(line);
    if (alarm) {
      alarms.add(alarm[1]);
      return;
    }
    const vault = VAULT_HACKED.exec(line);
    const voice = vault ? null : VAULT_VOICE.exec(line);
    if (!vault && !voice) return;
    const alarmed = vault ? alarms.has(vault[1]) : !voice?.[1];
    addNumbered(["vault", "vault-alarm"], alarmed ? "vault-alarm" : "vault", atSec);
  }

  function cacheLine(line: string, atSec: number): void {
    const cache = CACHE_OPENED.exec(line);
    const index = Number(cache?.[1] ?? cache?.[2] ?? 0);
    if (index <= caches) return;
    caches = index;
    if (!CACHE_STAGES.has(missionType) || steps.length >= MAX_STEPS) return;
    steps.push({ key: "cache", atSec, index });
  }

  function feedLine(line: string, atSec: number): void {
    // A Proxima ship can hold vaults too.
    if (missionType === "MT_INTEL" || missionType === "MT_RAILJACK") vaultLine(line, atSec);
    if (missionType === "MT_MOBILE_DEFENSE") {
      const terminal = TERMINAL_STEPS.find(([, pattern]) => pattern.test(line));
      if (terminal) addNumbered([terminal[0]], terminal[0], atSec);
      return;
    }
    cacheLine(line, atSec);
    if (missionType === "MT_HIVE" && HIVE_DESTROYED.test(line) && steps.length < MAX_STEPS) {
      steps.push({ key: "hive", atSec, index: countOf(["hive"]) + 1 });
    }
    if (missionType === "MT_VAULTS") {
      if (CELL_SEARCH.test(line)) searching = true;
      else if (searching && SEARCH_TERMINAL.test(line)) hacked += 1;
    }
    const step = SINGLE_STEPS[missionType]?.find(([, pattern]) => pattern.test(line));
    if (!step || steps.some((seen) => seen.key === step[0])) return;
    // Without the arrival the fight would seem to last the whole mission.
    if (step[0] === "boss-killed" && countOf(["boss-reached"]) === 0) return;
    // The last vault is what clears a spy ship.
    const last = steps[steps.length - 1];
    if (step[0] === "ship-cleared" && last && atSec - last.atSec < SAME_EVENT_SEC) return;
    steps.push({ key: step[0], atSec });
  }

  /** What the mission has several of; null for a mode that has none. */
  function objective(): MissionObjective | null {
    const vaults = countOf(["vault", "vault-alarm"]);
    if (missionType === "MT_INTEL" || vaults > 0) return { key: "vaults", count: vaults };
    if (missionType === "MT_MOBILE_DEFENSE") {
      return { key: "terminals", count: countOf(["terminal-done"]) };
    }
    if (missionType === "MT_HIVE") return { key: "hives", count: countOf(["hive"]) };
    return missionType === "MT_VAULTS" ? { key: "hacked", count: hacked } : null;
  }

  /** In a Netracell's kill zone, until its door has all the power it needs. */
  function inCell(): boolean {
    return countOf(["cell-reached"]) > countOf(["cell-cleared"]);
  }

  return {
    feedLine,
    inCell,
    objective,
    caches: (): number => caches,
    steps: (): MissionStep[] => steps,
  };
}
