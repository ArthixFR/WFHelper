<script lang="ts">
  import { tr } from "../lib/i18n.js";

  /** `name` is the friend whose app sent the data. */
  const { name, class: className = "" }: { name: string; class?: string } = $props();
</script>

<!-- Marks data a friend's app sent, as the overlays do with .shared-mark. -->
<span
  class="inline-flex shrink-0 {className}"
  title={$tr("common.sharedBy", { name })}
  data-shared-by
>
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    class="h-4 w-4"
    role="img"
    aria-label={$tr("common.sharedBy", { name })}
  >
    <circle cx="7" cy="7.4" r="3.7" />
    <path d="M.6 20a6.4 7.2 0 0 1 12.8 0z" />
    <circle cx="20.6" cy="5" r="2.9" />
    <circle cx="20.6" cy="19" r="2.9" />
    <path d="M13 9.2L20.6 5M14.6 15.6L20.6 19" stroke="currentColor" stroke-width="2" />
  </svg>
</span>
