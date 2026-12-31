import { writable, type Writable } from "svelte/store";

import {
  emptyRoadmapFilter,
  normalizeRoadmapFilter,
  RELIC_CHANCE_STEPS,
  type RoadmapFilter,
} from "../lib/masteryRoadmapFilter.js";
import {
  persistedBoolean,
  persistedPresetNumber,
  readStoredJson,
  writeStorage,
} from "../lib/persistence.js";

const FILTER_KEY = "wf_mastery_roadmap_filter";
const DEFAULT_RELIC_CHANCE = 50;

const filter = writable<RoadmapFilter>(
  readStoredJson(FILTER_KEY, normalizeRoadmapFilter, emptyRoadmapFilter),
);

/** What the MR Roadmap shows. The banner projects the same selection on the MR bar. */
export const roadmapFilter: Writable<RoadmapFilter> = {
  subscribe: filter.subscribe,
  set(value: RoadmapFilter): void {
    writeStorage(FILTER_KEY, JSON.stringify(value));
    filter.set(value);
  },
  update(fn: (value: RoadmapFilter) => RoadmapFilter): void {
    filter.update((current) => {
      const next = fn(current);
      writeStorage(FILTER_KEY, JSON.stringify(next));
      return next;
    });
  },
};

export const roadmapRelicsFirst = persistedBoolean("mastery-roadmap-relics-first", true);

/** Percent chance from which "Relics first" prefers your relics to a purchase. */
export const roadmapMinRelicChance = persistedPresetNumber(
  "mastery-roadmap-relics-min-chance",
  RELIC_CHANCE_STEPS,
  DEFAULT_RELIC_CHANCE,
);
