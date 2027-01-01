<script lang="ts">
  const { open, class: className = "" }: { open: boolean; class?: string } = $props();
</script>

<svg
  viewBox="0 0 16 16"
  width="10"
  height="10"
  class="shrink-0 transition-transform duration-150 {open ? 'rotate-90' : ''} {className}"
  aria-hidden="true"
>
  <path d="M5 3l6 5-6 5z" fill="currentColor" />
</svg>
