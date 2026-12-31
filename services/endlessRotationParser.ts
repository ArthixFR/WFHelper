// Mission and reward-rotation tracking from EE.log, for every mission. Pure state
// machine: the IPC layer feeds it lines and shows the loot table it points at.
// The arbitration parser keeps its own state; only the regexes are shared, so a
// game update that changes a line is fixed in one place.

import {
  ABORT_CONFIRMED,
  CLIENT_MISSION_JOIN,
  DEFENSE_REWARD,
  DEFENSE_WAVE,
  DISRUPTION_ROUND_DONE,
  EE_LOG_LINE_TS,
  EOM_COMMIT,
  MISSION_NAME,
  PENDING_SECTOR_JSON,
  PENDING_SECTOR_PLAIN,
  STATE_STARTED,
  SYNC_CONSUMABLES,
} from "./arbiRunParser";

/** The modes whose payouts are tracked by their own markers; "other" is any mission. */
export type MissionKind =
  | "survival"
  | "defense"
  | "excavation"
  | "interception"
  | "disruption"
  | "other";

export type RewardRotation = "A" | "B" | "C";

/** Endless modes pay out A, A, B, C, then the cycle starts over. */
const ROTATION_CYCLE: readonly RewardRotation[] = ["A", "A", "B", "C"];
/** RewardUtilities numbers the rotation it paid: 0 = A, 1 = B, 2 = C. */
const TIER_ROTATION: readonly RewardRotation[] = ["A", "B", "C"];

/** Disruption ignores the cycle: the round and the conduits defended in it pick the
 *  rotation (wiki table). Rows are rounds 1, 2, 3, 4+; columns 1 to 4 conduits. */
const DISRUPTION_TABLE: readonly (readonly RewardRotation[])[] = [
  ["A", "A", "A", "B"],
  ["A", "A", "B", "B"],
  ["A", "B", "B", "C"],
  ["B", "B", "C", "C"],
];

const MISSION_KIND_BY_MT: Readonly<Record<string, MissionKind>> = {
  MT_SURVIVAL: "survival",
  MT_DEFENSE: "defense",
  MT_EXCAVATE: "excavation",
  MT_TERRITORY: "interception",
  MT_ARTIFACT: "disruption",
};

// The n-th survival payout ("Gave reward tier 2 at 600.2"): the host of a classic
// survival and every client log it, the host of a tau survival does not.
const SURVIVAL_GAVE_REWARD = /SurvivalMission\.lua: .*Gave reward tier (\d+)/;
// Host and client: the rotation a reward screen paid. EndOfMatch repeats it for the
// whole run's rewards, so only the in-mission scripts count.
const REWARD_TIER = /(\w+)\.lua: RewardUtilities: Gave reward tier (\d+)/;
// Unconfirmed in a real log: excavator completion lines.
const EXCAVATION_DONE =
  /Excavat\w*\.lua: .*\b(?:complete[ds]?|finished|extracted|succeeded|success)\b/i;
const EXCAVATION_HINT = /Excavat\w*\.lua:/i;
const DISRUPTION_ROUND_START =
  /SentientArtifactMission\.lua: Disruption: State change: ARTIFACT_ROUND\s*$/;
const DISRUPTION_CONDUIT_DONE = /SentientArtifactMission\.lua: .*Completed defense for artifact/;
const DISRUPTION_ROUND_COUNT =
  /SentientArtifactMission\.lua: .*Total artifacts complete this round: (\d+)/;
const DISRUPTION_REWARD_GIVEN = /SentientArtifactMission\.lua: .*Endless mission reward given/;
// A client logs no state changes and no conduits, only this line once per round.
const DISRUPTION_CLIENT_REWARD =
  /SentientArtifactMission\.lua: .*Endless mission reward given \(client\)/;
// "SolNode239_Hard" is the Steel Path, "SolNode167_EliteAlert" an arbitration,
// "CrewBattleNode503" a railjack node.
const NODE_ID = /^([A-Za-z]*Node\d+)/;
const ARBITRATION_SECTOR = /_EliteAlert$/;

/** Two reward lines closer than this are one payout (UI creation + script line). */
const DEBOUNCE_SEC: Readonly<Record<MissionKind, number>> = {
  survival: 60,
  defense: 30,
  interception: 30,
  disruption: 5,
  // Two excavators can finish seconds apart, each paying its own reward.
  excavation: 2,
  other: 30,
};

const MAX_EXCAVATION_DIAGNOSTICS = 20;

interface MissionState {
  missionName: string | null;
  nodeId: string | null;
  missionTypeRaw: string | null;
  kind: MissionKind | null;
  arbitration: boolean;
  readySent: boolean;
  /** Rotations paid out so far in this mission. */
  completed: number;
  /** Defense only: last wave the log announced. */
  currentWave: number;
  /** Defense only: waves the first payout took (3, or 2 on mirror defense). */
  wavesPerRotation: number | null;
  /** Disruption only. */
  round: number;
  roundConduits: number;
  roundPending: boolean;
}

export interface NextMilestone {
  unit: "minute" | "wave" | "round" | "excavator";
  value: number;
}

interface MissionIdentity {
  kind: MissionKind;
  missionTypeRaw: string;
  nodeId: string;
  missionName: string | null;
  arbitration: boolean;
}

export type MissionReadyEvent = { type: "mission-ready" } & MissionIdentity;

export interface EndlessRotationEvent {
  type: "rotation-complete";
  kind: MissionKind;
  missionTypeRaw: string | null;
  nodeId: string | null;
  missionName: string | null;
  arbitration: boolean;
  /** 1-based count of payouts, this one included. */
  completed: number;
  /** null when the log does not tell (disruption as a client). */
  finished: RewardRotation | null;
  next: RewardRotation;
  /** What the next payout waits for, when the mode makes it predictable. */
  nextMilestone: NextMilestone | null;
  /** Disruption: conduits defended in the round just paid, and the rotation the
   *  next round pays for 1, 2, 3 or 4 conduits. */
  conduits: number | null;
  nextByConduits: RewardRotation[] | null;
  /** The line that triggered it, for the log. */
  trigger: string;
  /** The friend who hosts, when their app told of it. */
  via?: string;
}

export type EndlessParserEvent =
  | EndlessRotationEvent
  | MissionReadyEvent
  | { type: "mission-start"; missionName: string | null; nodeId: string | null }
  | { type: "mission-type"; kind: MissionKind; missionTypeRaw: string }
  | { type: "mission-end"; reason: "mission-end" | "aborted" }
  | { type: "diagnostic"; message: string };

/** Rotation of the n-th payout (1-based) on the A, A, B, C cycle. */
export function rotationForPayout(n: number): RewardRotation {
  const index = Math.max(0, Math.floor(n) - 1) % ROTATION_CYCLE.length;
  return ROTATION_CYCLE[index];
}

/** Disruption: the rotation a round pays for its conduits defended (1-4). */
export function disruptionRotation(round: number, conduits: number): RewardRotation {
  const row = DISRUPTION_TABLE[Math.min(Math.max(round, 1), 4) - 1];
  return row[Math.min(Math.max(conduits, 1), 4) - 1];
}

function missionKindFromRaw(mt: string): MissionKind {
  return MISSION_KIND_BY_MT[mt] ?? "other";
}

function nodeIdFrom(sector: string): string | null {
  return NODE_ID.exec(sector)?.[1] ?? null;
}

function freshState(): MissionState {
  return {
    missionName: null,
    nodeId: null,
    missionTypeRaw: null,
    kind: null,
    arbitration: false,
    readySent: false,
    completed: 0,
    currentWave: 0,
    wavesPerRotation: null,
    round: 0,
    roundConduits: 0,
    roundPending: false,
  };
}

interface ParserOptions {
  /** Seconds; used when a line carries no uptime stamp. */
  nowSec?: () => number;
}

interface PayoutInput {
  trigger: string;
  /** Rotation the game said it paid. */
  tier?: RewardRotation;
  /** Payout number the game gave (survival host). */
  count?: number;
}

export function createEndlessRotationParser(options: ParserOptions = {}) {
  const nowSec = options.nowSec ?? (() => Date.now() / 1000);
  let state: MissionState | null = null;
  let pendingSector: string | null = null;
  let lastPayoutSec = Number.NEGATIVE_INFINITY;
  let lastPayout: EndlessRotationEvent | null = null;
  let lastPayoutHadTier = false;
  let excavationDiagnostics = 0;

  function startMission(missionName: string | null, sector: string | null): EndlessParserEvent {
    state = freshState();
    state.missionName = missionName;
    state.nodeId = sector ? nodeIdFrom(sector) : null;
    state.arbitration =
      (missionName?.includes("Arbitration") ?? false) ||
      (sector !== null && ARBITRATION_SECTOR.test(sector));
    lastPayoutSec = Number.NEGATIVE_INFINITY;
    lastPayout = null;
    lastPayoutHadTier = false;
    excavationDiagnostics = 0;
    return { type: "mission-start", missionName, nodeId: state.nodeId };
  }

  function readyEvent(run: MissionState): MissionReadyEvent | null {
    if (run.readySent || !run.kind || !run.missionTypeRaw || !run.nodeId) return null;
    run.readySent = true;
    return {
      type: "mission-ready",
      kind: run.kind,
      missionTypeRaw: run.missionTypeRaw,
      nodeId: run.nodeId,
      missionName: run.missionName,
      arbitration: run.arbitration,
    };
  }

  function nextMilestone(run: MissionState): NextMilestone | null {
    const next = run.completed + 1;
    switch (run.kind) {
      case "survival":
        return { unit: "minute", value: next * 5 };
      case "defense":
        return run.wavesPerRotation ? { unit: "wave", value: next * run.wavesPerRotation } : null;
      case "interception":
        return { unit: "round", value: next };
      case "disruption":
        return { unit: "round", value: run.round + 1 };
      case "excavation":
        return { unit: "excavator", value: next };
      default:
        return null;
    }
  }

  /** The cycle position the count gives, unless the game named another rotation. */
  function nextAfter(finished: RewardRotation, completed: number): RewardRotation {
    if (rotationForPayout(completed) === finished) return rotationForPayout(completed + 1);
    // Out of step (joined mid-mission): the named rotation decides.
    return finished === "A" ? "A" : finished === "B" ? "C" : "A";
  }

  function emit(
    run: MissionState,
    ts: number,
    input: PayoutInput,
    finished: RewardRotation | null,
    next: RewardRotation,
    extra: Pick<EndlessRotationEvent, "conduits" | "nextByConduits"> = {
      conduits: null,
      nextByConduits: null,
    },
  ): EndlessRotationEvent {
    lastPayoutSec = ts;
    lastPayoutHadTier = input.tier !== undefined;
    const event: EndlessRotationEvent = {
      type: "rotation-complete",
      kind: run.kind ?? "other",
      missionTypeRaw: run.missionTypeRaw,
      nodeId: run.nodeId,
      missionName: run.missionName,
      arbitration: run.arbitration,
      completed: run.completed,
      finished,
      next,
      nextMilestone: nextMilestone(run),
      ...extra,
      trigger: input.trigger,
    };
    lastPayout = event;
    return event;
  }

  function payout(run: MissionState, ts: number, input: PayoutInput): EndlessRotationEvent | null {
    const kind = run.kind ?? "other";
    if (ts - lastPayoutSec < DEBOUNCE_SEC[kind]) {
      // The same payout seen again; the game's own rotation corrects a guess.
      if (input.tier && lastPayout && !lastPayoutHadTier && input.tier !== lastPayout.finished) {
        return emit(run, ts, input, input.tier, nextAfter(input.tier, run.completed));
      }
      if (input.tier) lastPayoutHadTier = true;
      return null;
    }
    run.completed = input.count && input.count > run.completed ? input.count : run.completed + 1;
    if (kind === "defense" && run.wavesPerRotation === null && run.currentWave > 0) {
      run.wavesPerRotation = run.currentWave;
    }
    const finished = input.tier ?? rotationForPayout(run.completed);
    return emit(run, ts, input, finished, nextAfter(finished, run.completed));
  }

  function settleDisruptionRound(
    run: MissionState,
    ts: number,
    conduits: number,
    trigger: string,
  ): EndlessRotationEvent | null {
    if (!run.roundPending) return null;
    run.roundPending = false;
    // Every conduit lost ends the mission as a failure, with nothing paid.
    if (conduits <= 0) return null;
    if (run.arbitration) {
      // Arbitration disruption pays every other round, on its own A, A, B, C table.
      if (run.round % 2 !== 0) return null;
      return payout(run, ts, { trigger });
    }
    return emitDisruptionRound(run, ts, conduits, trigger);
  }

  function emitDisruptionRound(
    run: MissionState,
    ts: number,
    conduits: number | null,
    trigger: string,
  ): EndlessRotationEvent {
    run.completed = run.round;
    const finished = conduits === null ? null : disruptionRotation(run.round, conduits);
    const nextByConduits = [1, 2, 3, 4].map((n) => disruptionRotation(run.round + 1, n));
    return emit(run, ts, { trigger }, finished, nextByConduits[3], { conduits, nextByConduits });
  }

  function clientDisruptionRound(run: MissionState, ts: number): EndlessRotationEvent | null {
    // Unconfirmed in a real log: whether an arbitration client logs the line every
    // round or only on the rounds that pay.
    if (run.arbitration) return null;
    // Unstamped lines run on another clock, so only a small gap either way is a repeat.
    if (Math.abs(ts - lastPayoutSec) < DEBOUNCE_SEC.disruption) return null;
    run.round++;
    return emitDisruptionRound(run, ts, null, "disruption-client-reward");
  }

  function disruptionLine(run: MissionState, line: string, ts: number): EndlessParserEvent | null {
    if (DISRUPTION_ROUND_START.test(line)) {
      // A round that closed without its count line pays on what was seen.
      const late = settleDisruptionRound(run, ts, run.roundConduits, "disruption-next-round");
      run.roundConduits = 0;
      return late;
    }
    if (DISRUPTION_CONDUIT_DONE.test(line)) {
      run.roundConduits++;
      return null;
    }
    if (DISRUPTION_ROUND_DONE.test(line)) {
      run.round++;
      run.roundPending = true;
      return null;
    }
    const count = DISRUPTION_ROUND_COUNT.exec(line);
    if (count) {
      return settleDisruptionRound(run, ts, parseInt(count[1], 10) || 0, "disruption-round-count");
    }
    if (!run.roundPending && DISRUPTION_CLIENT_REWARD.test(line)) {
      return clientDisruptionRound(run, ts);
    }
    if (DISRUPTION_REWARD_GIVEN.test(line)) {
      return settleDisruptionRound(run, ts, run.roundConduits, "disruption-reward-given");
    }
    return null;
  }

  function rewardTier(line: string): RewardRotation | undefined {
    const match = REWARD_TIER.exec(line);
    if (!match || match[1] === "EndOfMatch") return undefined;
    return TIER_ROTATION[parseInt(match[2], 10)] ?? undefined;
  }

  function payoutLine(run: MissionState, line: string, ts: number): EndlessParserEvent | null {
    if (run.kind === "disruption") return disruptionLine(run, line, ts);
    const tier = rewardTier(line);
    if (tier) return payout(run, ts, { trigger: "reward-tier", tier });
    switch (run.kind) {
      case "survival": {
        const gave = SURVIVAL_GAVE_REWARD.exec(line);
        if (gave) {
          return payout(run, ts, {
            trigger: "survival-tier",
            count: parseInt(gave[1], 10) || undefined,
          });
        }
        // A tau survival host only gets the reward screen; where the count line is
        // logged too, the debounce makes the two one payout.
        return DEFENSE_REWARD.test(line) ? payout(run, ts, { trigger: "defense-reward-ui" }) : null;
      }
      case "defense":
      case "interception":
        return DEFENSE_REWARD.test(line) ? payout(run, ts, { trigger: "defense-reward-ui" }) : null;
      case "excavation":
        if (EXCAVATION_DONE.test(line)) return payout(run, ts, { trigger: "excavation-done" });
        if (DEFENSE_REWARD.test(line)) return payout(run, ts, { trigger: "defense-reward-ui" });
        if (excavationDiagnostics < MAX_EXCAVATION_DIAGNOSTICS && EXCAVATION_HINT.test(line)) {
          excavationDiagnostics++;
          return { type: "diagnostic", message: line.trim().slice(0, 240) };
        }
        return null;
      default:
        return null;
    }
  }

  function missionTypeLine(
    run: MissionState,
    mt: string,
    nodeId: string | null,
  ): EndlessParserEvent[] {
    const out: EndlessParserEvent[] = [];
    if (nodeId && run.nodeId === null) run.nodeId = nodeId;
    if (run.missionTypeRaw === null) {
      run.missionTypeRaw = mt;
      run.kind = missionKindFromRaw(mt);
      out.push({ type: "mission-type", kind: run.kind, missionTypeRaw: mt });
    }
    const ready = readyEvent(run);
    if (ready) out.push(ready);
    return out;
  }

  function feedLine(line: string): EndlessParserEvent[] {
    if (!line) return [];
    const tsMatch = EE_LOG_LINE_TS.exec(line);
    const ts = tsMatch ? parseFloat(tsMatch[1]) : nowSec();

    const sector = PENDING_SECTOR_PLAIN.exec(line) ?? PENDING_SECTOR_JSON.exec(line);
    if (sector) {
      pendingSector = sector[1];
      return [];
    }

    const mission = MISSION_NAME.exec(line);
    if (mission) {
      const event = startMission(mission[1].trim(), pendingSector);
      pendingSector = null;
      return [event];
    }

    const sync = SYNC_CONSUMABLES.exec(line);
    if (!state) {
      // A mid-mission join logs no mission name; the client load starts it.
      const join = CLIENT_MISSION_JOIN.exec(line);
      if (join) return [startMission(null, join[1])];
      // Nor does every launch path; the in-mission consumables line names the node.
      const syncNode = sync ? nodeIdFrom(sync[2]) : null;
      if (!sync || !syncNode) return [];
      return [startMission(null, sync[2]), ...missionTypeLine(state!, sync[1], syncNode)];
    }
    const run: MissionState = state;

    if (ABORT_CONFIRMED.test(line)) {
      state = null;
      return [{ type: "mission-end", reason: "aborted" }];
    }
    if (EOM_COMMIT.test(line)) {
      state = null;
      return [{ type: "mission-end", reason: "mission-end" }];
    }

    if (sync) return missionTypeLine(run, sync[1], nodeIdFrom(sync[2]));
    const started = STATE_STARTED.exec(line);
    if (started) return missionTypeLine(run, started[1], null);

    if (!run.kind) return [];

    if (run.kind === "defense") {
      const wave = DEFENSE_WAVE.exec(line);
      if (wave) {
        run.currentWave = Math.max(run.currentWave, parseInt(wave[1], 10) || 0);
        return [];
      }
    }

    const event = payoutLine(run, line, ts);
    return event ? [event] : [];
  }

  return {
    feedLine,
    reset(): void {
      state = null;
      pendingSector = null;
      lastPayoutSec = Number.NEGATIVE_INFINITY;
      lastPayout = null;
      excavationDiagnostics = 0;
    },
  };
}

const UPTIME_STAMP = /^\s*\d+\.\d+\s+/;
/** DBWIN repeats arrive from the file 13-26 s later; keep above that lag. */
const ECHO_WINDOW_MS = 60_000;

/** DBWIN hands lines over at once and the file repeats them later. A file line
 *  counts unless DBWIN already delivered the same text; DBWIN only forwards the
 *  lines its prefilter lets through, so everything else comes from the file. */
export function createDbwinEchoGate(now: () => number = Date.now, windowMs = ECHO_WINDOW_MS) {
  const seen = new Map<string, number[]>();
  const keyOf = (line: string) => line.replace(UPTIME_STAMP, "").trim();
  function prune(at: number): void {
    for (const [key, times] of seen) {
      const fresh = times.filter((t) => at - t < windowMs);
      if (fresh.length > 0) seen.set(key, fresh);
      else seen.delete(key);
    }
  }
  return (line: string, source: "dbwin" | "file"): boolean => {
    const at = now();
    const key = keyOf(line);
    if (!key) return false;
    if (source === "dbwin") {
      if (seen.size > 256) prune(at);
      seen.set(key, [...(seen.get(key) ?? []), at]);
      return true;
    }
    const times = seen.get(key);
    if (!times) return true;
    const index = times.findIndex((t) => at - t < windowMs);
    if (index < 0) {
      seen.delete(key);
      return true;
    }
    times.splice(index, 1);
    if (times.length === 0) seen.delete(key);
    return false;
  };
}
