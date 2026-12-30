export interface LineChartPoint {
  x: number;
  value: number;
  /** Tooltip text. */
  detail: string;
}

export interface LineChartTick {
  x: number;
  label: string;
}

/** A text and what stands in for it where it does not fit. */
interface BandText {
  full: string;
  short: string;
}

/** A named stretch of the x axis, drawn behind the line. */
export interface LineChartBand {
  from: number;
  to: number;
  name: BandText;
  value: BandText;
  /** How strongly it is filled, from 0 to 1. */
  strength: number;
  /** Tooltip text. */
  detail: string;
}

const TIME_STEPS_SEC = [10, 15, 30, 60, 120, 300, 600, 900, 1_800, 3_600, 7_200];
const MAX_TIME_TICKS = 7;
const MAX_INDEX_TICKS = 12;

/** Width of a text in the charts' monospace font, in em; CJK signs are square. */
export function monoWidth(text: string): number {
  return [...text].reduce((sum, sign) => sum + (sign >= "\u2e80" ? 1 : 0.6), 0);
}

/** Names a series by place, 1 being the first: its ends, and round steps between them
 *  when every name would not fit. Names can repeat, as the waves of the Circuit do. */
export function indexTicks(names: readonly number[]): LineChartTick[] {
  const stride = names.length > MAX_INDEX_TICKS ? Math.ceil(names.length / MAX_INDEX_TICKS) : 1;
  return names
    .map((name, i) => ({ x: i + 1, label: String(name) }))
    .filter((_, i) => i === 0 || i === names.length - 1 || (i + 1) % stride === 0);
}

/** Round times inside the span. */
export function timeTicks(
  fromSec: number,
  toSec: number,
  label: (seconds: number) => string,
): LineChartTick[] {
  const step =
    TIME_STEPS_SEC.find((candidate) => (toSec - fromSec) / candidate <= MAX_TIME_TICKS - 1) ??
    Math.ceil((toSec - fromSec) / (MAX_TIME_TICKS - 1));
  const ticks: LineChartTick[] = [];
  for (let x = Math.ceil(fromSec / step) * step; x <= toSec; x += step) {
    ticks.push({ x, label: label(x) });
  }
  return ticks;
}

/** Whole numbers from the lowest value up, in steps of 1, 2 or 5 times a power of ten. */
export function valueTicks(min: number, max: number): number[] {
  const target = (max - min || 1) / 6;
  const magnitude = Math.pow(10, Math.floor(Math.log10(Math.max(1, target))));
  const step =
    [1, 2, 5].map((mult) => magnitude * mult).find((candidate) => candidate >= target) ??
    magnitude * 10;
  const ticks: number[] = [];
  for (let value = min; value <= max; value += step) ticks.push(value);
  return ticks;
}
