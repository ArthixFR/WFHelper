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

export function savePlannerEntry(entry: RivenPlannerEntry): RivenPlannerState {
  const current = getPlannerState();
  return save({ ...current, entries: { ...current.entries, [entry.weapon]: entry } });
}

export function deletePlannerEntry(weapon: string): RivenPlannerState {
  const current = getPlannerState();
  const entries = { ...current.entries };
  delete entries[weapon];
  return save({ ...current, entries, active: current.active === weapon ? null : current.active });
}

/** Points the roll overlay at a saved plan, or at none. */
export function setActivePlan(weapon: string | null, ding?: boolean): RivenPlannerState {
  const current = getPlannerState();
  const active = weapon && current.entries[weapon] ? weapon : null;
  return save({ ...current, active, ding: ding ?? current.ding });
}
