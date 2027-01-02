<script lang="ts">
  import { PLATINUM_ICON_URL } from "../../lib/assetUrls.js";
  import { tr } from "../../lib/i18n.js";

  interface Props {
    value: number | null;
    label?: string;
  }

  const { value, label = "" }: Props = $props();
</script>

<span class="inline-flex items-center gap-1" title={$tr("common.platinum")}>
  {#if label}<span class="text-text-muted">{label}</span>{/if}
  <img src={PLATINUM_ICON_URL} alt="" class="h-3.5 w-3.5 shrink-0 object-contain" />
  <strong class="tabular-nums text-text-primary">{value ?? "-"}</strong>
</span>
