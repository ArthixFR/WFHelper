<script lang="ts">
  /** Listing art. A dead URL falls back, then leaves a blank tile, never a broken image. */
  let {
    src,
    fallback = null,
    class: className = "",
  }: { src: string | null | undefined; fallback?: string | null; class?: string } = $props();

  let failed = $state<string[]>([]);
  const shown = $derived([src, fallback].find((url) => url && !failed.includes(url)) ?? null);
</script>

{#if shown}
  <img
    src={shown}
    alt=""
    class="shrink-0 rounded-[var(--radius-md)] bg-bg-deep object-contain {className}"
    loading="lazy"
    onerror={() => (failed = [...failed, shown])}
  />
{:else}
  <span class="block shrink-0 rounded-[var(--radius-md)] bg-surface-hover {className}"></span>
{/if}
