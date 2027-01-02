import fs from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import {
  closeElectronTestHarness,
  launchElectronTestHarness,
  openView,
} from "./electronTestHarness";

test("the update channel starts on stable and keeps the choice", async () => {
  const harness = await launchElectronTestHarness("wfh-update-channel-");
  try {
    const { page } = harness;
    await openView(page, "settings");
    const row = page.locator('[data-setting="update-channel"]');
    const stable = row.locator('[data-segment-value="stable"]');
    const beta = row.locator('[data-segment-value="beta"]');
    await expect(stable).toHaveAttribute("aria-pressed", "true");

    await beta.click();
    await expect(beta).toHaveAttribute("aria-pressed", "true");
    const saved = path.join(harness.sandboxDir, "user-data", "overlay-settings.json");
    await expect
      .poll(
        () => (JSON.parse(fs.readFileSync(saved, "utf8")) as Record<string, unknown>).updateChannel,
      )
      .toBe("beta");
  } finally {
    await closeElectronTestHarness(harness);
  }
});
