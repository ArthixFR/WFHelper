<script lang="ts">
  import { tr } from "../../lib/i18n.js";

  /** Inline number control: typed value + arrow steps. */
  export let value: number;
  export let min = 1;
  export let max = 99_999;
  /** Accessible name for the arrows, e.g. "price" or "quantity". */
  export let label: string;
  export let accent = false;
  export let onChange: (next: number) => void;

  function clamp(next: number): number {
    return Math.min(max, Math.max(min, next));
  }

  function step(delta: number): void {
    onChange(clamp((Number.isFinite(value) ? value : min) + delta));
  }

  function commitInput(event: Event): void {
    const target = event.currentTarget as HTMLInputElement;
    const raw = parseInt(target.value, 10);
    if (Number.isFinite(raw)) {
      onChange(clamp(raw));
    } else {
      target.value = String(value); // restore a cleared/garbage field
    }
  }
</script>

<!-- The whole row opens the side panel; edits must not. -->
<span
  class="inline-flex items-center gap-1"
  role="none"
  on:click|stopPropagation
  on:keydown|stopPropagation
>
  <input
    type="number"
    {min}
    {max}
    value={String(value)}
    aria-label={$tr("market.listedLabel", { label })}
    style="width: {Math.max(String(value).length, accent ? 4 : 3) + 1.5}ch"
    class="h-[2.4rem] rounded-[var(--radius-md)] border border-border-subtle bg-bg-base p-0 text-center font-display text-[1.3rem] font-bold leading-none outline-none
           hover:border-border-strong focus:border-accent
           [&::-webkit-inner-spin-button]:m-0 [&::-webkit-inner-spin-button]:appearance-none
           [&::-webkit-outer-spin-button]:appearance-none
           {accent ? 'text-accent-bright' : 'text-text-primary'}"
    on:change={commitInput}
  />
  <span class="flex flex-col gap-0.5">
    <button
      type="button"
      class="stepper-arrow"
      aria-label={$tr("market.increaseLabel", { label })}
      on:click={() => step(1)}
      ><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg></button
    >
    <button
      type="button"
      class="stepper-arrow"
      aria-label={$tr("market.decreaseLabel", { label })}
      on:click={() => step(-1)}
      ><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg></button
    >
  </span>
</span>

<style>
  .stepper-arrow {
    display: flex;
    width: 1.55rem;
    height: 1.12rem;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: var(--radius-sm);
    background: var(--ui-control-bg);
    padding: 0;
    color: var(--text-secondary);
    cursor: pointer;
  }
  .stepper-arrow:hover {
    background: var(--bg-hover);
    color: var(--accent-bright);
  }
  .stepper-arrow svg {
    width: 0.85rem;
    height: 0.85rem;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
