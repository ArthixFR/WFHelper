// The relics opened since the inventory was last read, for the relic plan. Rewards only
// reach the account when the mission ends, so until then the plan counts on what the
// reward screens showed; the inventory read after it then settles each of them.

import {
  OMNIA_FISSURE,
  PLAN_TIERS,
  planPartKey,
  wantedPartKeys,
  type RelicPlanOpening,
  type RelicPlanPush,
} from "../config/shared/relicPlan";
import type { RelicQuality } from "../config/shared/relicPlannerView";

/** An inventory synced a little before the end line still holds the mission's rewards. */
const SYNC_TOLERANCE_MS = 30_000;
/** The line with the player's own reward comes just before the cards. */
const OWN_REWARD_FRESH_MS = 25_000;
const MAX_OPENINGS = 200;

interface RewardCard {
  uniqueName: string | null;
  name: string;
  displayName?: string;
}

/** A relic the plan names, with all it can give in any refinement. */
export interface PlannedRelic {
  key: string;
  quality: RelicQuality;
  rewards: ReadonlySet<string>;
}

interface StoredOpening extends RelicPlanOpening {
  /** When its mission ended; null while it runs. */
  endedAt: number | null;
}

interface SessionDeps {
  /** The plan's list at this moment, best first. */
  planned: () => PlannedRelic[];
  onChange: () => void;
  now?: () => number;
}

/** "lith" to "axi" and "omnia" as the log tells them; anything else is no plan's fissure. */
export function planFissureOf(era: string | null | undefined): string | null {
  const known = [...PLAN_TIERS, OMNIA_FISSURE];
  return known.find((tier) => tier.toLowerCase() === String(era ?? "").toLowerCase()) ?? null;
}

export function createRelicPlanSession({ planned, onChange, now = Date.now }: SessionDeps) {
  let plan: RelicPlanPush | null = null;
  let openings: StoredOpening[] = [];
  let ownReward: { uniqueName: string; at: number } | null = null;
  let nextId = 1;

  const planKeys = (): Set<string> =>
    new Set((plan?.parts ?? []).map((part) => planPartKey(part.uniqueName)));

  /** The log says what the player's relic gave, not which relic it was. */
  function openedRelic(cards: readonly RewardCard[], own: string | null): PlannedRelic | null {
    const given = (own ? [own] : cards.map((card) => card.uniqueName))
      .filter((uniqueName): uniqueName is string => uniqueName !== null)
      .map(planPartKey);
    const list = planned();
    const gives = (relic: PlannedRelic): boolean => given.some((key) => relic.rewards.has(key));
    if (own) return list.find(gives) ?? null;
    return list[0] && gives(list[0]) ? list[0] : null;
  }

  function settle(change: () => void): void {
    change();
    onChange();
  }

  return {
    plan: () => plan,

    setPlan(next: RelicPlanPush): void {
      settle(() => (plan = next));
    },

    openings: (): RelicPlanOpening[] =>
      openings.map(({ endedAt: _endedAt, ...opening }) => opening),

    /** The plan has parts, so its openings are worth following. */
    isActive: () => (plan?.parts.length ?? 0) > 0,

    /** "VoidProjections: local player gets reward": before any choice. */
    onOwnReward(uniqueName: string): void {
      ownReward = { uniqueName, at: now() };
    },

    /** A reward screen closed. `selected` is the card the triangle was last read on. */
    onOpened(cards: readonly RewardCard[], selected: number | null): void {
      const own =
        ownReward && now() - ownReward.at <= OWN_REWARD_FRESH_MS ? ownReward.uniqueName : null;
      ownReward = null;
      if (!plan || plan.parts.length === 0 || (cards.length === 0 && !own)) return;

      const relic = openedRelic(cards, own);
      const wanted = wantedPartKeys(plan.parts, openings);
      const wantedCards = cards.filter(
        ({ uniqueName }) => uniqueName !== null && wanted.has(planPartKey(uniqueName)),
      );
      // The part the plan opened this relic for goes before one a teammate's gave.
      const likely =
        wantedCards.find(({ uniqueName }) => relic?.rewards.has(planPartKey(uniqueName ?? ""))) ??
        wantedCards[0];
      const read = selected !== null ? cards[selected] : undefined;
      const opening: StoredOpening = {
        id: nextId++,
        at: now(),
        relic: relic?.key ?? null,
        quality: relic?.quality ?? null,
        options: cards.map((card) => ({ ...card })),
        picked: read ? read.uniqueName : (likely?.uniqueName ?? null),
        source: read || !likely ? "screen" : "guess",
        endedAt: null,
      };
      settle(() => (openings = [...openings, opening].slice(-MAX_OPENINGS)));
    },

    /** The player names the reward they took; null for none the plan looks for. */
    correct(id: number, picked: string | null): void {
      if (!openings.some((opening) => opening.id === id)) return;
      settle(() => {
        openings = openings.map((opening) =>
          opening.id === id ? { ...opening, picked, source: "player" } : opening,
        );
      });
    },

    /** That relic was never opened, or not by this player. */
    forget(id: number): void {
      if (!openings.some((opening) => opening.id === id)) return;
      settle(() => (openings = openings.filter((opening) => opening.id !== id)));
    },

    onMissionEnd(at: number = now()): void {
      openings = openings.map((opening) => ({ ...opening, endedAt: opening.endedAt ?? at }));
    },

    /** What the finished mission really gave, which settles every guess. */
    onMissionRewards(items: ReadonlyArray<{ uniqueName: string; count: number }>): void {
      const ended = openings.filter((opening) => opening.endedAt !== null);
      if (ended.length === 0) return;
      const keys = planKeys();
      const gained = new Map<string, { uniqueName: string; count: number }>();
      for (const { uniqueName, count } of items) {
        const key = planPartKey(uniqueName);
        if (!keys.has(key)) continue;
        gained.set(key, { uniqueName, count: count + (gained.get(key)?.count ?? 0) });
      }

      const settled = new Map(ended.map((opening) => [opening.id, opening.picked]));
      for (const key of keys) {
        const real = gained.get(key)?.count ?? 0;
        const taken = ended.filter(({ id }) => {
          const picked = settled.get(id);
          return picked !== null && picked !== undefined && planPartKey(picked) === key;
        });
        for (const { id } of taken.slice(real)) settled.set(id, null);
      }
      for (const [key, { uniqueName, count }] of gained) {
        const known = [...settled.values()].filter(
          (picked) => picked !== null && planPartKey(picked) === key,
        ).length;
        const free = ended.filter(({ id }) => {
          const picked = settled.get(id);
          return !picked || !keys.has(planPartKey(picked));
        });
        const showed = (opening: StoredOpening): boolean =>
          opening.options.some((card) => card.uniqueName && planPartKey(card.uniqueName) === key);
        const order = [...free.filter(showed), ...free.filter((opening) => !showed(opening))];
        for (const { id } of order.slice(0, Math.max(0, count - known))) {
          settled.set(id, uniqueName);
        }
      }
      settle(() => {
        openings = openings.map((opening) =>
          settled.has(opening.id)
            ? { ...opening, picked: settled.get(opening.id) ?? null, source: "inventory" }
            : opening,
        );
      });
    },

    /** An inventory that already holds the rewards of the missions ended before it. */
    onInventory(syncedAt: number): void {
      const left = openings.filter(
        ({ endedAt }) => endedAt === null || syncedAt < endedAt - SYNC_TOLERANCE_MS,
      );
      if (left.length !== openings.length) settle(() => (openings = left));
    },
  };
}
