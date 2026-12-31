<script lang="ts">
  import { tr } from "../lib/i18n.js";

  interface Props {
    /** Text beside the icon; without it the hint lives in the tooltip alone. */
    label?: string | null;
    class?: string;
  }

  const { label = null, class: className = "" }: Props = $props();
</script>

<!-- Marks a missing part that is obtained as a blueprint rather than ready made. -->
<span
  class="inline-flex shrink-0 items-center gap-1 text-xs text-info {className}"
  title={$tr("common.partNeedsBlueprint")}
  data-needs-blueprint
>
  <svg
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linejoin="round"
    class="h-3.5 w-3.5 shrink-0"
    role="img"
    aria-label={label ? undefined : $tr("common.partNeedsBlueprint")}
    aria-hidden={label ? "true" : undefined}
  >
    <path d="M3 2h6.5L13 5.5V14H3Z" />
    <path d="M9.5 2v3.5H13" />
    <path d="M5.5 8.5h5M5.5 11h5" stroke-linecap="round" />
  </svg>
  {#if label}<span>{label}</span>{/if}
</span>
