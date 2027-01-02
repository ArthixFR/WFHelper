import path from "node:path";

import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";

import type { NativeImage } from "electron";

import { selectedRewardCard } from "../../services/rewardPick";

const DIR = path.resolve(__dirname, "../../scripts/reward-scan-e2e/fixtures/public");
const SCREENS = [
  { file: "real-full-4p-fr-ui90.png", count: 4, selected: 0, configured: 0.9 },
  { file: "real-full-4p-16x10.png", count: 4, selected: 1 },
  { file: "real-full-2p.png", count: 2, selected: 0 },
  { file: "real-full-4p-fps.png", count: 4, selected: 0 },
  { file: "real-full-4p-1080x607.png", count: 4, selected: 2 },
];

type Recolour = (b: number, g: number, r: number) => [number, number, number];

// Interface themes only change colours, so each stands for a family of them.
const THEMES: Record<string, Recolour> = {
  "its own colours": (b, g, r) => [b, g, r],
  "a light theme": (b, g, r) => [255 - b, 255 - g, 255 - r],
  "a dark red theme": (b, g, r) => [b * 0.3, g * 0.3, r * 0.75],
  "a faint theme": (b, g, r) => [60 + b * 0.35, 60 + g * 0.35, 60 + r * 0.35],
};

interface Screen {
  bitmap: Buffer;
  width: number;
  height: number;
}

const imageOf = ({ bitmap, width, height }: Screen): NativeImage =>
  ({ getSize: () => ({ width, height }), toBitmap: () => bitmap }) as unknown as NativeImage;

const screens = new Map<string, Screen>();

beforeAll(async () => {
  for (const { file } of SCREENS) {
    const { data, info } = await sharp(path.join(DIR, file))
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    for (let at = 0; at < data.length; at += 4) {
      [data[at], data[at + 2]] = [data[at + 2], data[at]];
    }
    const { width, height } = info;
    screens.set(file, { bitmap: data, width, height });
  }
});

/** Everything above the rarity bars, which keep their colours in every theme. */
function recoloured({ bitmap, width, height }: Screen, recolour: Recolour): Buffer {
  const out = Buffer.from(bitmap);
  const end = Math.floor(height * 0.42) * width * 4;
  for (let at = 0; at < end; at += 4) {
    const [b, g, r] = recolour(out[at], out[at + 1], out[at + 2]);
    out[at] = b;
    out[at + 1] = g;
    out[at + 2] = r;
  }
  return out;
}

describe("selectedRewardCard", () => {
  for (const { file, count, selected, configured = 0.99 } of SCREENS) {
    for (const [theme, recolour] of Object.entries(THEMES)) {
      it(`reads ${file} in ${theme}`, () => {
        const screen = screens.get(file)!;
        const image = imageOf({ ...screen, bitmap: recoloured(screen, recolour) });
        expect(selectedRewardCard(image, configured, count)).toBe(selected);
      });
    }
  }

  it("reads a 4K screen without holding the app up", async () => {
    const source = screens.get("real-full-4p-fps.png")!;
    const { width, height } = { width: 3840, height: 2160 };
    const bitmap = await sharp(source.bitmap, {
      raw: { width: source.width, height: source.height, channels: 4 },
    })
      .resize(width, height, { kernel: "nearest" })
      .raw()
      .toBuffer();
    const started = performance.now();
    expect(selectedRewardCard(imageOf({ bitmap, width, height }), 0.99, 4)).toBe(0);
    expect(performance.now() - started).toBeLessThan(400);
  });

  it("says nothing when the corner is covered", () => {
    const screen = screens.get("real-full-4p-fps.png")!;
    const covered = Buffer.from(screen.bitmap);
    for (let y = 200; y < 300; y++) {
      covered.fill(20, (y * screen.width + 640) * 4, (y * screen.width + 740) * 4);
    }
    expect(selectedRewardCard(imageOf({ ...screen, bitmap: covered }), 0.99, 4)).toBeNull();
  });

  it("says nothing of another number of cards, or of no cards", () => {
    const screen = screens.get("real-full-4p-fps.png")!;
    expect(selectedRewardCard(imageOf(screen), 0.99, 2)).toBeNull();
    const empty = Buffer.alloc(screen.bitmap.length, 30);
    expect(selectedRewardCard(imageOf({ ...screen, bitmap: empty }), 0.99, 4)).toBeNull();
  });
});
