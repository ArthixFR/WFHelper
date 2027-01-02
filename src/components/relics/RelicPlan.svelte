<script lang="ts">
  import RelicPlanGoals from "./RelicPlanGoals.svelte";
  import RelicPlanNext from "./RelicPlanNext.svelte";
  import RelicPlanRelics from "./RelicPlanRelics.svelte";
  import { tr } from "../../lib/i18n.js";
  import { buildParsedItemFromDb } from "../../lib/parsedItemFromDb.js";
  import { slugsWithoutPrice } from "../../lib/relic/planPrices.js";
  import { planSetOptions } from "../../lib/relic/relicPlan.js";
  import { fetchPriceBySlug } from "../../lib/wfm/wfmPrice.js";
  import { componentOwnership, inventoryData, itemDb, wfmItems } from "../../stores/data.js";
  import { activeItem } from "../../stores/modals.js";
  import { relicPlanView } from "../../stores/relicPlan.js";
  import { relicDb } from "../../stores/relics.js";

  const options = $derived(planSetOptions($itemDb, $relicDb));
  const view = $derived($relicPlanView);

  // The bundled prices cover most sets; the rest is asked for once.
  const asked: Record<string, true> = {};
  $effect(() => {
    for (const slug of slugsWithoutPrice(view?.goals ?? [], $wfmItems)) {
      if (asked[slug]) continue;
      asked[slug] = true;
      void fetchPriceBySlug(slug).catch(() => {});
    }
  });

  function openSet(root: string): void {
    const entry = $itemDb[root];
    if (entry) activeItem.set(buildParsedItemFromDb(root, entry, $componentOwnership));
  }
</script>

{#if !$relicDb || options.length === 0}
  <div class="empty-state"><p>{$tr("relics.loading")}</p></div>
{:else}
  <div class="grid gap-5" data-relic-plan>
    <RelicPlanGoals goals={view?.goals ?? []} {options} onOpen={openSet} />
    {#if view}
      {#if !$inventoryData}
        <p class="m-0 text-sm text-warning">{$tr("relicPlan.noInventory")}</p>
      {/if}
      <div class="flex flex-wrap items-start gap-5">
        <div class="min-w-0 flex-[999_1_34rem]"><RelicPlanRelics {view} /></div>
        <div class="min-w-0 flex-[1_1_20rem]"><RelicPlanNext {view} /></div>
      </div>
    {/if}
  </div>
{/if}
