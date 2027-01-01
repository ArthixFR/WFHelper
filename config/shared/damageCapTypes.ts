/** Hits past the damage cap, shared by the main process, the overlay and the app. */

/** The int32 ceiling the game clamps a hit to. */
export const DAMAGE_CAP = 2_147_483_647;
/** Hits kept with their real amount per mission: every one of them, short of a mission no
 *  player runs. Past it the weakest count as hits without an amount. */
export const DAMAGE_CAP_EXACT_HITS = 2_000;
/** Missions with capped hits kept in the history. */
export const DAMAGE_CAP_HISTORY_LIMIT = 100;

export interface DamageCapHit {
  /** Epoch ms when the app read the hit. */
  at: number;
  /** What the hit would have done without the cap; the cap itself when not exact. */
  base: number;
  /** False when the log only showed the hit went past the cap, not by how much. */
  exact: boolean;
  /** "explosion", "electricity"…: the damage type key, null when unknown. */
  damageType: string | null;
  /** Readable name of what dealt it: a warframe, a weapon, a companion. */
  sourceLabel: string;
  /** Unique name of the source item, when the log gave one. */
  sourceType: string | null;
  /** Player who dealt it; only the host's log carries other players' hits. */
  player: string | null;
  /** True for the local player's hits, false for a teammate's, null when unknown. */
  mine: boolean | null;
  /** The friend whose app sent it; absent for one read from this player's log. */
  sharedBy?: string;
  /** Hits this one stands for, once older ones without an amount are folded together. */
  times?: number;
}

export interface DamageCapMission {
  id: string;
  startedAt: number;
  /** Null while the mission runs. */
  endedAt: number | null;
  node: string | null;
  nodeLabel: string | null;
  missionName: string | null;
  /** Every capped hit seen; missions saved by older versions listed fewer. */
  count: number;
  /** Highest real damage of the mission. */
  maxBase: number;
  /** Newest first. Older ones without an amount read the same, so they are one per source
   *  and player. */
  hits: DamageCapHit[];
}

export interface DamageCapState {
  current: DamageCapMission | null;
  /** Ended missions with at least one capped hit, newest first. */
  history: DamageCapMission[];
}
