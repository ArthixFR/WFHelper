// Per-mission record of hits past the damage cap. Fed by the IPC layer with the
// mission boundaries from the rotation parser and the hits from the damage parser;
// ended missions with at least one capped hit go to a small history file.

import {
  DAMAGE_CAP,
  DAMAGE_CAP_EXACT_HITS,
  DAMAGE_CAP_HISTORY_LIMIT,
  type DamageCapHit,
  type DamageCapMission,
  type DamageCapState,
} from "../config/shared/damageCapTypes";
import { asRecord } from "../config/shared/objectValidation";
import { damageTypeKey, humanizeSourceType, type CappedHit } from "./damageCapParser";

const HISTORY_VERSION = 1;
const MAX_LABEL_CHARS = 120;
const MAX_ID_CHARS = 256;
const MAX_PLAYER_CHARS = 64;
/** A mission's exact hits, and far more than its sources. */
const MAX_STORED_HITS = DAMAGE_CAP_EXACT_HITS + 300;
/** Kept one by one while the mission runs, for the card and for a late twin. */
const RECENT_HITS = 20;
/** Two PCs tell of the same hit within this: a batch, the ping and a late log line. */
const SAME_HIT_MS = 5_000;

interface StoredHistory {
  version: number;
  missions: DamageCapMission[];
}

export interface DamageCapStore {
  read(): StoredHistory | null;
  write(payload: StoredHistory): void;
}

interface HitOwner {
  player: string | null;
  mine: boolean | null;
  /** The friend whose app told of the hit; none when this player's log did. */
  from?: string;
}

/** A hit another PC may tell of too. */
interface RecentHit {
  entry: DamageCapHit;
  target: string;
  from: string | undefined;
  at: number;
}

interface DamageCapTrackerDeps {
  now?: () => number;
  /** Name of the item a source unique name points at, when the database has it. */
  sourceLabel?: (sourceType: string) => string | null;
  nodeLabel?: (nodeId: string) => string | null;
  store?: DamageCapStore;
  /** A mission went to the history. */
  onChange?: () => void;
}

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function shortString(value: unknown, max: number): string | null {
  return typeof value === "string" && value.length > 0 && value.length <= max ? value : null;
}

/** The first test versions only marked a friend's own hits as shared. */
function reviveSharedBy(record: Record<string, unknown>): string | null {
  return shortString(record.shared === true ? record.player : record.sharedBy, MAX_PLAYER_CHARS);
}

function reviveHit(raw: unknown): DamageCapHit | null {
  const record = asRecord(raw);
  if (!record || !finite(record.at) || !finite(record.base)) return null;
  const sourceLabel = shortString(record.sourceLabel, MAX_LABEL_CHARS);
  if (!sourceLabel) return null;
  const sharedBy = reviveSharedBy(record);
  return {
    at: record.at,
    base: record.base,
    // Older records only ever held exact amounts.
    exact: record.exact !== false,
    damageType: damageTypeKey(shortString(record.damageType, 40)),
    sourceLabel,
    sourceType: shortString(record.sourceType, MAX_ID_CHARS),
    player: shortString(record.player, MAX_PLAYER_CHARS),
    // Hits saved before the owner was tracked were the player's own or unknown.
    mine: typeof record.mine === "boolean" ? record.mine : null,
    ...(sharedBy ? { sharedBy } : {}),
    ...(Number.isInteger(record.times) && (record.times as number) > 1
      ? { times: record.times as number }
      : {}),
  };
}

function reviveMission(raw: unknown): DamageCapMission | null {
  const record = asRecord(raw);
  if (!record) return null;
  const id = shortString(record.id, 64);
  if (!id || !finite(record.startedAt) || !finite(record.count) || !finite(record.maxBase)) {
    return null;
  }
  const hits = Array.isArray(record.hits)
    ? record.hits
        .slice(0, MAX_STORED_HITS)
        .map(reviveHit)
        .filter((hit): hit is DamageCapHit => !!hit)
    : [];
  return {
    id,
    startedAt: record.startedAt,
    endedAt: finite(record.endedAt) ? record.endedAt : record.startedAt,
    node: shortString(record.node, 64),
    nodeLabel: shortString(record.nodeLabel, MAX_LABEL_CHARS),
    missionName: shortString(record.missionName, MAX_LABEL_CHARS),
    count: Math.max(0, Math.floor(record.count)),
    maxBase: record.maxBase,
    hits,
  };
}

export function reviveDamageCapHistory(raw: unknown): StoredHistory | null {
  const record = asRecord(raw);
  if (!record || record.version !== HISTORY_VERSION || !Array.isArray(record.missions)) {
    return null;
  }
  return {
    version: HISTORY_VERSION,
    missions: record.missions
      .slice(0, DAMAGE_CAP_HISTORY_LIMIT)
      .map(reviveMission)
      .filter((mission): mission is DamageCapMission => !!mission),
  };
}

/** Folds the hits past the first `single` that have no amount, and the weakest of the others
 *  when there are too many. */
function compacted(hits: readonly DamageCapHit[], single: number): DamageCapHit[] {
  const older = hits.slice(single);
  const exact = older.filter((hit) => hit.exact);
  const weakest = new Set(
    exact.length > DAMAGE_CAP_EXACT_HITS
      ? exact.sort((a, b) => b.base - a.base).slice(DAMAGE_CAP_EXACT_HITS)
      : [],
  );
  const kept: DamageCapHit[] = [];
  const folded = new Map<string, DamageCapHit>();
  for (const hit of older) {
    if (hit.exact && !weakest.has(hit)) {
      kept.push(hit);
      continue;
    }
    const key = [hit.sourceLabel, hit.player, hit.mine, hit.sharedBy].join("\u0000");
    const newer = folded.get(key);
    folded.set(
      key,
      newer
        ? { ...newer, times: (newer.times ?? 1) + (hit.times ?? 1) }
        : { ...hit, base: DAMAGE_CAP, exact: false },
    );
  }
  const rest = [...kept, ...folded.values()].sort((a, b) => b.at - a.at);
  return [...hits.slice(0, single), ...rest];
}

function leafOf(sourceType: string | null): string {
  return sourceType?.slice(sourceType.lastIndexOf("/") + 1) ?? "";
}

export function createDamageCapTracker(deps: DamageCapTrackerDeps = {}) {
  const now = deps.now ?? Date.now;
  let current: DamageCapMission | null = null;
  let history: DamageCapMission[] | null = null;
  let sequence = 0;
  let recent: RecentHit[] = [];

  function loadedHistory(): DamageCapMission[] {
    history ??= deps.store?.read()?.missions ?? [];
    return history;
  }

  function newMission(
    missionName: string | null,
    node: string | null,
    startedAt = now(),
  ): DamageCapMission {
    return {
      id: `${startedAt.toString(36)}-${(sequence++).toString(36)}`,
      startedAt,
      endedAt: null,
      node,
      nodeLabel: node ? (deps.nodeLabel?.(node) ?? null) : null,
      missionName,
      count: 0,
      maxBase: 0,
      hits: [],
    };
  }

  function labelOf(sourceType: string | null): string {
    if (!sourceType) return "?";
    const known = deps.sourceLabel?.(sourceType);
    return (known || humanizeSourceType(sourceType)).slice(0, MAX_LABEL_CHARS);
  }

  /** Ends the running mission; true when it had hits and went to the history. */
  function close(): boolean {
    const done = current;
    current = null;
    if (!done) return false;
    if (done.count === 0) return false;
    done.hits = compacted(done.hits, 0);
    done.endedAt = now();
    const missions = [done, ...loadedHistory()].slice(0, DAMAGE_CAP_HISTORY_LIMIT);
    history = missions;
    deps.store?.write({ version: HISTORY_VERSION, missions });
    return true;
  }

  /** The same hit as another PC told of it. The player's own log has it without an amount
   *  when the enemy was still alive there; the host's has the amount when the enemy was
   *  already dead there. Both number the enemies alike, and one PC logs a hit once. */
  function takeTwin(hit: CappedHit, owner: HitOwner): DamageCapHit | null {
    const since = now() - SAME_HIT_MS;
    recent = recent.filter(({ at }) => at >= since);
    const twin = recent.find(
      ({ entry, target, from }) =>
        target === hit.target &&
        from !== owner.from &&
        entry.exact === (hit.base === null) &&
        entry.player?.toLowerCase() === owner.player?.toLowerCase() &&
        leafOf(entry.sourceType) === leafOf(hit.sourceType),
    );
    if (!twin) return null;
    recent = recent.filter((other) => other !== twin);
    return twin.entry;
  }

  return {
    /** A mission is being entered; a mission still open is closed first. */
    missionStart(missionName: string | null, node: string | null): void {
      const hadOpen = close();
      current = newMission(missionName, node);
      if (hadOpen) deps.onChange?.();
    },

    /** The node can arrive after the mission start (in-mission lines name it). */
    missionNode(node: string): void {
      if (!current || current.node) return;
      current.node = node;
      current.nodeLabel = deps.nodeLabel?.(node) ?? null;
    },

    missionEnd(): void {
      if (close()) deps.onChange?.();
    },

    /** Records a capped hit and who dealt it; returns the mission it now belongs to. */
    hit(hit: CappedHit, owner: HitOwner = { player: null, mine: null }): DamageCapMission {
      current ??= newMission(null, null);
      const twin = takeTwin(hit, owner);
      if (twin && hit.base === null) return current;
      if (twin && hit.base !== null) {
        twin.base = hit.base;
        twin.exact = true;
        twin.damageType = damageTypeKey(hit.damageType);
        current.maxBase = Math.max(current.maxBase, twin.base);
        return current;
      }
      const entry: DamageCapHit = {
        at: now(),
        base: hit.base ?? DAMAGE_CAP,
        exact: hit.base !== null,
        damageType: damageTypeKey(hit.damageType),
        sourceLabel: labelOf(hit.sourceType),
        sourceType: hit.sourceType,
        player: owner.player ? owner.player.slice(0, MAX_PLAYER_CHARS) : null,
        mine: owner.mine,
        ...(owner.from ? { sharedBy: owner.from } : {}),
      };
      if (hit.target && entry.player) {
        recent.push({ entry, target: hit.target, from: owner.from, at: entry.at });
      }
      current.count += 1;
      current.maxBase = Math.max(current.maxBase, entry.base);
      current.hits = compacted([entry, ...current.hits], RECENT_HITS);
      return current;
    },

    current(): DamageCapMission | null {
      return current;
    },

    state(): DamageCapState {
      return {
        current: current && current.count > 0 ? current : null,
        history: loadedHistory(),
      };
    },
  };
}
