import fs from "node:fs";
import { getGameLocale, onGameLocaleChange } from "./gameLocale";
import { withScope } from "./logger";
import { withLocalizedRewardNames } from "./rewardOcrNames";
import { createEraOcr, createRewardOcrRunner } from "./rewardScannerOcr";
import { recognizeRewardStripOnnx, rewardOcrOnnxAvailable } from "./rewardOcrOnnx";
import { SCANNER_TUNING } from "./rewardScannerSupport";
import { detectRelicSelectionEra as detectRelicSelectionEraWithOcr } from "./rewardScannerEra";
import {
  resetFrameDedup,
  runRewardScanPipeline,
  type PreCaptureResult,
  type RewardScanSettings,
} from "./rewardScannerPipeline";
import type { SortedItem } from "./rewardScannerMatch";
import type { RewardReader } from "./rewardScannerSlotScan";
import { REFERENCE_WARFRAME_UI_SCALE } from "../config/runtime/overlaySettings";

import { captureScreenFast } from "./screenCapture";
import { selectedRewardCard } from "./rewardPick";

export { captureSourceMeta } from "./screenCapture";
export { resetFrameDedup };

const log = withScope("rewardScanner");

const REWARD_SCAN_SETTINGS: RewardScanSettings = Object.freeze({
  cropPreset: "balanced",
  ocrPasses: 2,
  matchThreshold: 0.74,
  ocrTimeoutMs: 15_000,
});

const { runOCR, runOCRBuffer, runOCRStructuredBuffer } = createRewardOcrRunner({
  log,
  getRequestedEngine: () => "windows",
  ocrScriptPath: SCANNER_TUNING.paths.ocrScript,
  engineWindows: "windows",
});

let relicItems: SortedItem[] = [];
let sortedItems: SortedItem[] = [];

// Longest spelling first: the band pass lets a longer name claim its phrase.
function rebuildMatchPool(): void {
  const pool = withLocalizedRewardNames(relicItems);
  const spelling = (item: SortedItem) => item.ocrName || item.name;
  sortedItems = pool.sort((a, b) => spelling(b).length - spelling(a).length);
  const localized = pool.length - relicItems.length;
  log.info(
    `[RewardScanner] Item list updated: ${relicItems.length} items` +
      (localized > 0 ? `, ${localized} localized spellings (${getGameLocale()})` : ""),
  );
}

export function setRelicItems(items: SortedItem[]): void {
  relicItems = Array.isArray(items) ? items : [];
  rebuildMatchPool();
}

// The client prints names in the game language the user picked, so a change of
// it swaps the localized half of the pool.
onGameLocaleChange(() => {
  if (relicItems.length > 0) rebuildMatchPool();
});

const eraOcr = createEraOcr({
  runOCR,
  runOCRBuffer,
  recognizeStrip: recognizeRewardStripOnnx,
  stripAvailable: rewardOcrOnnxAvailable,
  readFile: (imagePath) => fs.readFileSync(imagePath),
});

export function detectRelicSelectionEra(
  options: { timeoutMs?: number; preferredDisplayId?: string | null; labelOnly?: boolean } = {},
): ReturnType<typeof detectRelicSelectionEraWithOcr> {
  return detectRelicSelectionEraWithOcr(options, eraOcr, REWARD_SCAN_SETTINGS);
}

export async function scanRewardsDetailed(
  preCapture?: PreCaptureResult | null,
  scanOptions?: { reader?: RewardReader; warframeUiScale?: number },
): Promise<{
  items: SortedItem[];
  meta: Record<string, unknown>;
} | null> {
  if (sortedItems.length === 0) {
    log.warn("[RewardScanner] No relic items loaded - call setRelicItems() first");
    return null;
  }

  return runRewardScanPipeline({
    preCapture,
    sortedItems,
    settings: {
      ...REWARD_SCAN_SETTINGS,
      warframeUiScale: scanOptions?.warframeUiScale ?? REFERENCE_WARFRAME_UI_SCALE,
    },
    runOCRStructuredBuffer,
    // Windows OCR does not exist off-Windows; pin the cross-platform onnx reader.
    reader: process.platform === "win32" ? scanOptions?.reader : "onnx",
  });
}

/** Which of the `count` cards on screen is selected now; null when the capture cannot tell. */
export async function readSelectedRewardCard(
  count: number,
  warframeUiScale: number,
): Promise<number | null> {
  const capture = await captureScreenFast(null);
  return capture ? selectedRewardCard(capture.image, warframeUiScale, count) : null;
}
