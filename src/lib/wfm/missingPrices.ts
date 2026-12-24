import { getCachedPriceState } from "./priceCache.js";
import { fetchPriceBySlug } from "./wfmPrice.js";
import { rendererPriceCacheKey } from "../../../config/shared/wfmCacheKeys.js";

interface PriceRef {
  slug: string;
  rank: number | null;
}

interface MissingPriceLoader {
  /** Queues every price the cache has no answer for, each at most once. */
  request: (refs: readonly PriceRef[]) => void;
  stop: () => void;
}

/** Fills price gaps one low-priority request at a time, so opening a view never
 *  bursts at the backend. The price cache announces each arrival itself. */
export function createMissingPriceLoader(): MissingPriceLoader {
  const asked = new Set<string>();
  const queue: PriceRef[] = [];
  let running = false;
  let stopped = false;

  async function drain(): Promise<void> {
    if (running) return;
    running = true;
    for (let ref = queue.shift(); ref && !stopped; ref = queue.shift()) {
      await fetchPriceBySlug(ref.slug, { rank: ref.rank, priority: "low" });
    }
    running = false;
  }

  return {
    request(refs) {
      for (const ref of refs) {
        const key = rendererPriceCacheKey(ref.slug, ref.rank);
        if (asked.has(key) || getCachedPriceState(key)) continue;
        asked.add(key);
        queue.push(ref);
      }
      void drain();
    },
    stop() {
      stopped = true;
      queue.length = 0;
    },
  };
}
