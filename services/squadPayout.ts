// A payout as the friend who hosts shares it, and how it meets the one this player's own
// log tells of. A client's log has neither a disruption's conduits nor a defense's waves,
// and in an arbitration disruption no payout at all.

import type {
  EndlessRotationEvent,
  MissionKind,
  MissionReadyEvent,
  NextMilestone,
  RewardRotation,
} from "./endlessRotationParser";

/** Both logs tell of one payout within this; two payouts are minutes apart. */
const SAME_PAYOUT_MS = 20_000;
/** The other modes tell a client as much as their host. */
const LACKING: ReadonlySet<MissionKind> = new Set(["disruption", "defense"]);

export interface SharedPayout {
  missionType: string;
  completed: number;
  finished: RewardRotation;
  next: RewardRotation;
  nextMilestone: NextMilestone | null;
  conduits: number | null;
  nextByConduits: RewardRotation[] | null;
}

/** What to share of a payout: null when it says no more than a client's own log. */
export function payoutToShare(event: EndlessRotationEvent): SharedPayout | null {
  const { kind, missionTypeRaw, finished, nextMilestone } = event;
  if (!missionTypeRaw || !finished || !LACKING.has(kind)) return null;
  // Without a wave count this is a client, or a defense that has no waves.
  if (kind === "defense" && !nextMilestone) return null;
  const { completed, next, conduits, nextByConduits } = event;
  return {
    missionType: missionTypeRaw,
    completed,
    finished,
    next,
    nextMilestone,
    conduits,
    nextByConduits,
  };
}

export function createPayoutMerger(now: () => number = Date.now) {
  let mission: MissionReadyEvent | null = null;
  /** When the last payout came from this player's log, and from the host's app, while the
   *  other one is still to come. */
  let ownAt = Number.NEGATIVE_INFINITY;
  let sharedAt = Number.NEGATIVE_INFINITY;

  function reset(next: MissionReadyEvent | null = null): void {
    mission = next;
    ownAt = Number.NEGATIVE_INFINITY;
    sharedAt = Number.NEGATIVE_INFINITY;
  }

  return {
    reset,

    /** A payout in this player's log: false when the host's app had it on screen already. */
    own(event: EndlessRotationEvent): boolean {
      if (!LACKING.has(event.kind)) return true;
      const known = now() - sharedAt <= SAME_PAYOUT_MS;
      sharedAt = Number.NEGATIVE_INFINITY;
      if (!known) ownAt = now();
      return !known;
    },

    /** The host's payout as an event of this player's mission; null when it is not theirs.
     *  `completes` tells the card of the same payout is up from their own log. */
    shared(
      { missionType, ...payout }: SharedPayout,
      from: string,
    ): { event: EndlessRotationEvent; completes: boolean } | null {
      if (!mission || mission.missionTypeRaw !== missionType || !LACKING.has(mission.kind)) {
        return null;
      }
      const completes = now() - ownAt <= SAME_PAYOUT_MS;
      ownAt = Number.NEGATIVE_INFINITY;
      if (!completes) sharedAt = now();
      const { kind, missionTypeRaw, nodeId, missionName, arbitration } = mission;
      const event: EndlessRotationEvent = {
        type: "rotation-complete",
        kind,
        missionTypeRaw,
        nodeId,
        missionName,
        arbitration,
        ...payout,
        via: from,
        trigger: "host-app",
      };
      return { event, completes };
    },
  };
}
