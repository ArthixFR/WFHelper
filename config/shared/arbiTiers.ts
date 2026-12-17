/** Community tier list for arbitration nodes, best first. browse.wf ranks every
 *  node missing from the list as F, so F also covers the unrated ones. */
const ARBI_TIERS = ["S", "A", "B", "C", "D", "F"] as const;
export type ArbiTier = (typeof ARBI_TIERS)[number];

/** Star chart node id (e.g. "SolNode149") to its tier. */
export type ArbiTierMap = Readonly<Record<string, ArbiTier>>;

export interface ArbiTiersPayload {
  /** Null until the list has been fetched once (or read from the disk cache). */
  tiers: ArbiTierMap | null;
  fetchedAt: number | null;
}

const TIER_SET: ReadonlySet<string> = new Set(ARBI_TIERS);
const NODE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_]{1,63}$/;
/** One `NodeId: "S",` entry per line of browse.wf's arbyTiers.js. */
const TIER_LINE = /^\s*["']?([A-Za-z][A-Za-z0-9_]{1,63})["']?\s*:\s*["']([A-Za-z])["']\s*,?\s*$/gm;

function isArbiTier(value: unknown): value is ArbiTier {
  return typeof value === "string" && TIER_SET.has(value);
}

/** Read the tier entries out of the arbyTiers.js script, without running it. */
export function parseArbyTiersScript(text: string): Record<string, ArbiTier> {
  const tiers: Record<string, ArbiTier> = {};
  for (const match of String(text || "").matchAll(TIER_LINE)) {
    const tier = match[2].toUpperCase();
    if (isArbiTier(tier)) tiers[match[1]] = tier;
  }
  return tiers;
}

/** Keep only well-formed entries of an untrusted map (disk cache, IPC). */
export function sanitizeArbiTierMap(raw: unknown): Record<string, ArbiTier> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const tiers: Record<string, ArbiTier> = {};
  for (const [nodeId, tier] of Object.entries(raw)) {
    if (NODE_ID_PATTERN.test(nodeId) && isArbiTier(tier)) tiers[nodeId] = tier;
  }
  return Object.keys(tiers).length > 0 ? tiers : null;
}

/** Tier of a node: null when the list or the node id is unknown, F when the
 *  list leaves the node out (browse.wf's reading). */
export function arbiTierFor(
  tiers: ArbiTierMap | null | undefined,
  nodeId: string | null | undefined,
): ArbiTier | null {
  if (!tiers || !nodeId) return null;
  return Object.prototype.hasOwnProperty.call(tiers, nodeId) ? tiers[nodeId] : "F";
}
