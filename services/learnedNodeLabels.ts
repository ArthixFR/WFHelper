// Labels of nodes that neither DE's region table nor @wfcd/items lists, as the
// game logged them, kept across restarts so the mission history can name them.

import { createJsonCache } from "./jsonCache";

const NODE_ID = /^[A-Za-z]*Node\d+$/;

/** A name a player can read: for some bounties the game logs a raw
 *  /Lotus/Language/... key in place of the mission name. */
function isReadableLabel(label: unknown): label is string {
  return typeof label === "string" && label.trim() !== "" && !label.trim().startsWith("/");
}

const cache = createJsonCache<Record<string, string>>("learned-node-labels.json", (parsed) => {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const out: Record<string, string> = {};
  for (const [nodeId, label] of Object.entries(parsed)) {
    if (NODE_ID.test(nodeId) && isReadableLabel(label)) out[nodeId] = label;
  }
  return out;
});

let labels: Map<string, string> | null = null;
const listeners = new Set<() => void>();

/** Called after a new label is saved. */
export function onNodeLabelLearned(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function loaded(): Map<string, string> {
  labels ??= new Map(Object.entries(cache.read() ?? {}));
  return labels;
}

export function learnedNodeLabel(nodeId: string): string | null {
  return loaded().get(nodeId) ?? null;
}

/** Saves the label; false when it was already known as such. */
export function rememberNodeLabel(nodeId: string, label: string): boolean {
  if (!NODE_ID.test(nodeId) || !isReadableLabel(label)) return false;
  const map = loaded();
  if (map.get(nodeId) === label) return false;
  map.set(nodeId, label);
  cache.write(Object.fromEntries(map));
  for (const listener of listeners) listener();
  return true;
}

export function resetLearnedNodeLabelsForTest(): void {
  labels = null;
}
