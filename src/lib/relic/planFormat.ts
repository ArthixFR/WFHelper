/** "44 %", and never a flat zero for what can still happen. */
export function formatPlanChance(chance: number, locale: string): string {
  const percent = (value: number): string =>
    value.toLocaleString(locale, { style: "percent", maximumFractionDigits: 0 });
  return chance > 0 && chance < 0.01 ? `< ${percent(0.01)}` : percent(chance);
}
