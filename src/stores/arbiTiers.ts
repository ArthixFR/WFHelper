import { readable } from "svelte/store";

import { invoke } from "../lib/ipc.js";
import { log } from "../lib/log.js";
import type { ArbiTierMap } from "../../config/shared/arbiTiers.js";

/** Node tier list (arbi.guide). Read from main whenever a view starts showing
 *  it; main keeps the list cached, so a read costs no network. Null until the
 *  list has ever been fetched. */
export const arbiTiers = readable<ArbiTierMap | null>(null, (set) => {
  invoke("getArbiTiers")
    .then((payload) => {
      if (payload.tiers) set(payload.tiers);
    })
    .catch((err: unknown) => {
      log.warn("[ArbiTiers] load failed", String(err));
    });
});
