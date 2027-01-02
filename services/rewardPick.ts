// Which card is selected on the relic reward screen. The game marks it with a small
// triangle in its top right corner, in the colour of the interface theme, so only the
// shape is looked for. EE.log never tells which reward was taken.

import type { NativeImage } from "electron";

import { aspectScaleFor, findRewardCardsInBitmap } from "./rewardScannerImage";

/** Sizes as shares of the distance between two cards, measured on real 1080p to 1200p screens. */
const PITCH_OF_SCREEN = 0.125;
const TOP_ABOVE_CENTRE = 1.304;
const GAP_RIGHT_OF_CARD = 0.011;
const TRIANGLE_SIZE = 0.117;
/** The interface scale is only known to the percent, which outer cards feel most. */
const PITCH_STRETCHES = [1, 0.985, 1.01, 1.02, 1.03];
/** A hovered card grows a little. */
const SEARCH_REACH = 0.025;

/** Real screens: 268 and more for the selected card, 4 at most for the others. */
const MIN_SCORE = 70;
const MIN_LEAD = 50;
const REFERENCE_ASPECT = 16 / 9;
/** Where the card bars sit right between two percents of the interface scale. */
const NEARBY_SCALES = [0, 0.01, -0.01, 0.02, -0.02];

interface Colour {
  b: number;
  g: number;
  r: number;
}

/** Offsets from the corner, left and down: inside the triangle, and just past its long side. */
interface Mask {
  inside: Array<[number, number]>;
  past: Array<[number, number]>;
}

function triangleMask(size: number): Mask {
  const mask: Mask = { inside: [], past: [] };
  const step = Math.max(1, Math.floor(size / 24));
  for (let left = 2; left < size; left += step) {
    for (let down = 2; down < size; down += step) {
      const reach = (left + down) / size;
      if (reach < 0.82) mask.inside.push([left, down]);
      else if (reach > 1.2 && reach < 1.75) mask.past.push([left, down]);
    }
  }
  return mask;
}

/** Colour distance between the two zones, less for a triangle that is not one flat colour. */
function cornerScore(
  bitmap: Buffer,
  width: number,
  height: number,
  right: number,
  top: number,
  { inside, past }: Mask,
): number {
  const mean = (offsets: Array<[number, number]>): { colour: Colour; spread: number } | null => {
    let b = 0;
    let g = 0;
    let r = 0;
    let squares = 0;
    for (const [left, down] of offsets) {
      const x = right - left;
      const y = top + down;
      if (x < 0 || y < 0 || x >= width || y >= height) return null;
      const at = (y * width + x) * 4;
      b += bitmap[at];
      g += bitmap[at + 1];
      r += bitmap[at + 2];
      squares += bitmap[at] ** 2 + bitmap[at + 1] ** 2 + bitmap[at + 2] ** 2;
    }
    const count = offsets.length;
    const colour = { b: b / count, g: g / count, r: r / count };
    const variance = squares / count - colour.b ** 2 - colour.g ** 2 - colour.r ** 2;
    return { colour, spread: Math.sqrt(Math.max(0, variance)) };
  };
  const triangle = mean(inside);
  const around = mean(past);
  if (!triangle || !around) return Number.NEGATIVE_INFINITY;
  const distance = Math.hypot(
    triangle.colour.b - around.colour.b,
    triangle.colour.g - around.colour.g,
    triangle.colour.r - around.colour.r,
  );
  return distance - 1.5 * triangle.spread;
}

/** Index of the selected card among `count`, left to right; null when no corner stands out.
 *  `bitmap` is BGRA, as Electron hands it over. `uiScale` has to come from the cards of
 *  this very frame: a few percent off, the art of an item can pass for the triangle. */
function findSelectedCard(
  bitmap: Buffer,
  width: number,
  height: number,
  count: number,
  uiScale: number,
): number | null {
  if (count < 1 || count > 4 || bitmap.length < width * height * 4) return null;
  const canvasWidth = Math.min(width, height * REFERENCE_ASPECT);
  const basePitch = PITCH_OF_SCREEN * canvasWidth * uiScale;
  const mask = triangleMask(Math.round(basePitch * TRIANGLE_SIZE));
  if (mask.inside.length < 12 || mask.past.length < 12) return null;
  const reach = Math.max(2, Math.round(basePitch * SEARCH_REACH));
  // A 4K triangle takes a wider step as well as a 1080p one takes a single pixel.
  const stride = Math.max(1, Math.round(reach / 6));

  const best = new Array<number>(count).fill(Number.NEGATIVE_INFINITY);
  for (const stretch of PITCH_STRETCHES) {
    const pitch = basePitch * stretch;
    const top = Math.round(height / 2 - TOP_ABOVE_CENTRE * pitch);
    for (let card = 0; card < count; card++) {
      const right = Math.round(width / 2 + (card + 1 - count / 2 - GAP_RIGHT_OF_CARD) * pitch);
      for (let dx = -reach; dx <= reach; dx += stride) {
        for (let dy = -reach; dy <= reach; dy += stride) {
          const score = cornerScore(bitmap, width, height, right + dx, top + dy, mask);
          if (score > best[card]) best[card] = score;
        }
      }
    }
  }

  const selected = best.indexOf(Math.max(...best));
  const runnerUp = Math.max(...best.filter((_, card) => card !== selected), 0);
  return best[selected] >= MIN_SCORE && best[selected] - runnerUp >= MIN_LEAD ? selected : null;
}

/** The same for a capture of the game; null too when it does not show `count` cards. */
export function selectedRewardCard(
  image: NativeImage,
  uiScale: number,
  count: number,
): number | null {
  const { width, height } = image.getSize();
  if (!(width > 0) || !(height > 0)) return null;
  const bitmap = image.toBitmap();
  const aspect = aspectScaleFor(image);
  for (const nearby of NEARBY_SCALES) {
    const cards = findRewardCardsInBitmap(bitmap, width, height, uiScale + nearby, aspect);
    if (cards.count === count) return findSelectedCard(bitmap, width, height, count, cards.uiScale);
  }
  return null;
}
