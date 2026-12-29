import type { SpawnNode } from "./spawnNodeTypes";

/** A mission known to spawn a synthesis target, named in the game language. */
export type SynthesisMission = Pick<
  SpawnNode,
  "nodeId" | "node" | "planet" | "missionKey" | "mission" | "minLevel" | "maxLevel"
>;

/** Simaris' daily synthesis target, as the inventory states it. */
export interface SynthesisTarget {
  /** Dictionary key of the enemy name; tells one target from another. */
  tag: string;
  /** Game-language enemy name. */
  name: string;
  /** False while Simaris only offers it. */
  accepted: boolean;
  scans: number;
  scansRequired: number;
  /** Captures first, then the higher level; empty when the wiki lists none. */
  missions: SynthesisMission[];
}
