<script lang="ts">
  type MarketIconName = "eye" | "eyeOff" | "edit" | "delete" | "external";

  const PATHS: Record<MarketIconName, string[]> = {
    eye: ["M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z", "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"],
    eyeOff: [
      "M9.9 5.2A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3 3.7",
      "M6.5 6.6A17 17 0 0 0 2 12s3.6 7 10 7a10 10 0 0 0 5.2-1.5",
      "M9.9 9.9a3 3 0 0 0 4.2 4.2",
      "M3 3l18 18",
    ],
    edit: ["M4 20h4L19 9l-4-4L4 16z", "M13 7l4 4"],
    delete: ["M4 7h16", "M9 7V4h6v3", "M6 7l1 13h10l1-13", "M10 11v5", "M14 11v5"],
    external: ["M14 4h6v6", "M20 4l-9 9", "M18 14v6H4V6h6"],
  };

  let { name }: { name: MarketIconName } = $props();
</script>

<svg
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
  class="h-[1.15rem] w-[1.15rem] shrink-0"
  aria-hidden="true"
>
  {#each PATHS[name] as path (path)}
    <path d={path} />
  {/each}
</svg>
