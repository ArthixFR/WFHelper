// The riven planner's saved plans, kept in the user data folder.

import { createJsonCache } from "./jsonCache";
import {
  emptyPlannerState,
  sanitizePlannerState,
  type RivenPlannerEntry,
  type RivenPlannerState,
} from "../config/shared/rivenPlanState";

const cache = createJsonCache<RivenPlannerState>("riven-plans.json", (parsed) =>
  sanitizePlannerState(parsed),
);

let state: RivenPlannerState | null = null;

export function getPlannerState(): RivenPlannerState {
  state ??= cache.read() ?? emptyPlannerState();
  return state;
}

function save(next: RivenPlannerState): RivenPlannerState {
  state = next;
  cache.write(next);
  return next;
}

/** Saves a plan and makes it the one the roll overlay follows. */
export function savePlannerEntry(entry: RivenPlannerEntry): RivenPlannerState {
  const current = getPlannerState();
  return save({
    ...current,
    active: entry.weapon,
    entries: { ...current.entries, [entry.weapon]: entry },
  });
}

export function deletePlannerEntry(weapon: string): RivenPlannerState {
  const current = getPlannerState();
  const entries = { ...current.entries };
  delete entries[weapon];
  return save({ ...current, entries, active: current.active === weapon ? null : current.active });
}

/** Turns the roll overlay's plan check, or its sound, on or off. */
export function setPlanFollow(follow?: boolean, ding?: boolean): RivenPlannerState {
  const current = getPlannerState();
  return save({ ...current, follow: follow ?? current.follow, ding: ding ?? current.ding });
}
