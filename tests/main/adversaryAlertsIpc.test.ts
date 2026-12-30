import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SOURCE_CHANNELS } from "../../config/shared/notifications";

interface Deps {
  deliverable: () => boolean;
  notify: (title: string, body: string) => void;
}

const h = vi.hoisted(() => ({
  deps: null as Deps | null,
  routes: { native: true, webhook: false },
  webhookConfigured: false,
  onlyWhileRunning: false,
  running: null as boolean | null,
  dispatched: [] as unknown[],
  native: [] as unknown[],
}));

vi.mock("../../ipc/inventoryIpc", () => ({ addInventoryListener: () => () => {} }));
vi.mock("../../ipc/worldStateIpc", () => ({
  sendDesktopNotificationRaw: (...args: unknown[]) => void h.native.push(args),
}));
vi.mock("../../services/itemDatabase", () => ({ lookupItem: () => null }));
vi.mock("../../services/warframeStatus", () => ({ isWarframeRunningCached: () => h.running }));
vi.mock("../../services/adversaryVendorAlerts", () => ({
  initAdversaryVendorAlerts: (deps: Deps) => {
    h.deps = deps;
  },
  checkAdversaryVendorsSoon: () => {},
  stopAdversaryVendorAlerts: () => {},
}));
vi.mock("../../services/notificationChannels", () => ({
  dispatch: (payload: unknown, deliverNative?: () => void) => {
    h.dispatched.push(payload);
    deliverNative?.();
  },
  getChannelState: () => ({
    webhooks: { discord: { configured: h.webhookConfigured }, generic: { configured: false } },
    sources: { ...DEFAULT_SOURCE_CHANNELS, adversaryVendors: h.routes },
    nativeOnlyWhileGameRunning: h.onlyWhileRunning,
  }),
}));

import { register } from "../../ipc/adversaryAlertsIpc";

function deps(): Deps {
  register();
  return h.deps as Deps;
}

describe("adversary alert routing", () => {
  beforeEach(() => {
    h.routes = { native: true, webhook: false };
    h.webhookConfigured = false;
    h.onlyWhileRunning = false;
    h.running = null;
    h.dispatched.length = 0;
    h.native.length = 0;
  });

  it("routes under its own source and files the entry with the world alerts", () => {
    deps().notify("Eleanor", "Coda Hema");
    expect(h.dispatched).toEqual([
      { source: "adversaryVendors", title: "Eleanor", body: "Coda Hema" },
    ]);
    expect(h.native).toEqual([["Eleanor", "Coda Hema", "world"]]);
  });

  it("waits for the game when desktop notifications are held without it", () => {
    h.onlyWhileRunning = true;
    h.running = false;
    expect(deps().deliverable()).toBe(false);
    h.running = true;
    expect(deps().deliverable()).toBe(true);
  });

  it("counts a webhook only once it is configured", () => {
    h.routes = { native: false, webhook: true };
    expect(deps().deliverable()).toBe(false);
    h.webhookConfigured = true;
    expect(deps().deliverable()).toBe(true);
  });
});
