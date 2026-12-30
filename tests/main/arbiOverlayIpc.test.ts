import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ArbiLiveStats } from "../../config/shared/arbiTypes";
import {
  ARBI_LIVE_UPDATED,
  ARBI_LIVE_WATCH,
  ARBI_SUMMARY_CLOSE,
  ARBI_SUMMARY_DATA,
  ARBI_SUMMARY_READY,
} from "../../config/shared/ipcChannels";

const state = vi.hoisted(() => {
  const value = {
    visible: true,
    handlers: new Map<string, (event: { sender: { id: number } }) => void>(),
    mouse: vi.fn(),
    focusable: vi.fn(),
    ready: vi.fn(() => true),
    clearAutoHide: vi.fn(),
    hide: vi.fn(() => {
      value.visible = false;
    }),
    create: vi.fn(),
    send: vi.fn(),
    autoHide: vi.fn(),
    setInteractive: vi.fn(),
    restoreAfterUnfocus: vi.fn(),
    returnFocus: vi.fn(),
    options: null as null | { neverClickThrough?: () => boolean },
    live: null as ArbiLiveStats | null,
    mission: null as { pace: { recentKpm: number | null } | null } | null,
    detailedAsked: [] as boolean[],
    invokers: new Map<string, (event: { sender: unknown }, ...args: unknown[]) => unknown>(),
    settings: {} as Record<string, unknown>,
  };
  return value;
});

vi.mock("electron", () => ({ app: { getAppPath: () => "D:/app" }, BrowserWindow: {}, screen: {} }));
vi.mock("../../services/logger", () => ({ withScope: () => ({ info: vi.fn(), warn: vi.fn() }) }));
vi.mock("../../services/windowSecurity", () => ({ hardenBrowserWindowNavigation: vi.fn() }));
vi.mock("../../ipc/context", () => ({
  default: {
    arbiSummaryWindow: { isDestroyed: () => false, setFocusable: state.focusable },
    get overlaySettings() {
      return state.settings;
    },
  },
}));
vi.mock("../../ipc/overlay/clickThrough", () => ({ setClickThrough: state.mouse }));
vi.mock("../../ipc/ipcSecurity", () => ({
  assertArbiSummarySender: vi.fn(),
  assertMainRendererSender: vi.fn(),
  handleAuthorized: (
    channel: string,
    _guard: unknown,
    handler: (event: { sender: unknown }, ...args: unknown[]) => unknown,
  ) => {
    state.invokers.set(channel, handler);
  },
  onAuthorized: (
    channel: string,
    _guard: unknown,
    handler: (event: { sender: { id: number } }) => void,
  ) => {
    state.handlers.set(channel, handler);
  },
}));
vi.mock("../../ipc/overlay/zOrder", () => ({
  registerZOrderSubscriber: vi.fn(),
  returnFocusToWarframe: state.returnFocus,
  syncUnfocusHide: vi.fn(),
}));
vi.mock("../../ipc/overlay/windows", () => ({
  createOverlayWindowBoundsChangeHandler: () => vi.fn(),
  createOverlayWindowsController: (options: { neverClickThrough?: () => boolean }) => ({
    ...((state.options = options), {}),
    isHiddenByUnfocus: () => false,
    setOverlayInteractiveMode: state.setInteractive,
    restoreAfterUnfocus: state.restoreAfterUnfocus,
    isOverlayWindowVisible: () => state.visible,
    clearOverlayAutoHideTimer: state.clearAutoHide,
    hideOverlayWindow: state.hide,
    markRendererReady: state.ready,
    createOverlayWindow: state.create,
    sendOverlayEvent: state.send,
    scheduleOverlayAutoHide: state.autoHide,
  }),
}));
vi.mock("../../services/missionStats", () => ({ liveMission: () => state.mission }));
vi.mock("../../services/arbiRunTracker", () => ({
  getLiveArbiStats: (detailed = false) => {
    state.detailedAsked.push(detailed);
    return state.live;
  },
}));

import {
  isArbiLiveShown,
  register,
  setArbiLiveInteractive,
  syncArbiLiveOverlay,
} from "../../ipc/arbiOverlayIpc";

describe("arbitration overlay readiness", () => {
  beforeEach(() => {
    state.visible = true;
    state.mouse.mockClear();
    state.focusable.mockClear();
    state.ready.mockClear();
    state.hide.mockClear();
    state.clearAutoHide.mockClear();
    state.handlers.clear();
    register();
  });

  it("leaves the window's input state to the controller when the renderer reports ready", () => {
    state.handlers.get(ARBI_SUMMARY_READY)!({ sender: { id: 1 } });

    expect(state.ready).toHaveBeenCalledExactlyOnceWith(1);
    expect(state.mouse).not.toHaveBeenCalled();
    expect(state.focusable).not.toHaveBeenCalled();
  });

  it("closes through the controller and leaves the window mapped", () => {
    state.handlers.get(ARBI_SUMMARY_CLOSE)!({ sender: { id: 1 } });

    expect(state.clearAutoHide).toHaveBeenCalledOnce();
    expect(state.hide).toHaveBeenCalledOnce();
    expect(state.visible).toBe(false);
  });

  // A summary hidden for unfocus is not visible either; the close must still
  // clear that state or the summary comes back on refocus with no timer.
  it("hides through the controller even when nothing is on screen", () => {
    state.visible = false;
    state.handlers.get(ARBI_SUMMARY_CLOSE)!({ sender: { id: 1 } });

    expect(state.clearAutoHide).toHaveBeenCalledOnce();
    expect(state.hide).toHaveBeenCalledOnce();
  });
});

function liveStats(overrides: Partial<ArbiLiveStats> = {}): ArbiLiveStats {
  return {
    node: "Casta (Ceres)",
    missionType: "defense",
    missionTypeRaw: "MT_DEFENSE",
    elapsedSec: 600,
    rotations: 3,
    drones: 60,
    totalEnemies: 1_200,
    expectedVitusMean: 20,
    expectedVitusStd: 4,
    avgDroneIntervalSec: 10,
    saturationPct: 55.55,
    players: ["Tenno"],
    hostTelemetry: true,
    ...overrides,
  };
}

describe("arbitration live stats", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    for (const fn of [state.create, state.send, state.autoHide, state.hide, state.clearAutoHide]) {
      fn.mockClear();
    }
    state.handlers.clear();
    state.live = null;
    state.settings = { arbiLiveOverlayEnabled: true };
    register();
  });

  afterEach(() => {
    state.settings = {};
    syncArbiLiveOverlay();
    vi.useRealTimers();
  });

  it("shows the run as it goes and repaints it every 2 s", () => {
    state.live = liveStats();
    vi.advanceTimersByTime(2_000);
    expect(state.create).toHaveBeenCalledOnce();
    expect(state.send).toHaveBeenLastCalledWith(
      ARBI_SUMMARY_DATA,
      expect.objectContaining({ live: true, drones: 60, killsPerMin: 120, pctTimeAt15Plus: 55.6 }),
    );

    state.live = liveStats({ drones: 70 });
    vi.advanceTimersByTime(2_000);
    expect(state.create).toHaveBeenCalledOnce();
    expect(state.send).toHaveBeenLastCalledWith(
      ARBI_SUMMARY_DATA,
      expect.objectContaining({ drones: 70 }),
    );
  });

  it("adds the KPM of the last minute, or none while it is unknown", () => {
    state.live = liveStats();
    vi.advanceTimersByTime(2_000);
    expect(state.send).toHaveBeenLastCalledWith(
      ARBI_SUMMARY_DATA,
      expect.objectContaining({ recentKpm: null }),
    );
    state.mission = { pace: { recentKpm: 312.4 } };
    vi.advanceTimersByTime(2_000);
    state.mission = null;
    expect(state.send).toHaveBeenLastCalledWith(
      ARBI_SUMMARY_DATA,
      expect.objectContaining({ recentKpm: 312.4 }),
    );
  });

  it("lets the card fade once the run ends", () => {
    state.live = liveStats();
    vi.advanceTimersByTime(2_000);
    state.live = null;
    vi.advanceTimersByTime(2_000);
    expect(state.autoHide).toHaveBeenCalledExactlyOnceWith(10_000);
  });

  it("shows nothing for a client, whose log has no AI data", () => {
    state.live = liveStats({ hostTelemetry: false });
    vi.advanceTimersByTime(4_000);
    expect(state.create).not.toHaveBeenCalled();
  });

  it("stays closed for the rest of the run once dismissed", () => {
    state.live = liveStats();
    vi.advanceTimersByTime(2_000);
    state.handlers.get(ARBI_SUMMARY_CLOSE)!({ sender: { id: 1 } });
    state.send.mockClear();
    vi.advanceTimersByTime(4_000);
    expect(state.send).not.toHaveBeenCalled();

    // The next run shows again.
    state.live = null;
    vi.advanceTimersByTime(2_000);
    state.live = liveStats();
    vi.advanceTimersByTime(2_000);
    expect(state.create).toHaveBeenCalledTimes(2);
  });

  it("stays off until the setting is on, and hides when it goes off", () => {
    state.live = liveStats();
    state.settings = {};
    syncArbiLiveOverlay();
    vi.advanceTimersByTime(4_000);
    expect(state.create).not.toHaveBeenCalled();

    state.settings = { arbiLiveOverlayEnabled: true };
    syncArbiLiveOverlay();
    vi.advanceTimersByTime(2_000);
    expect(state.create).toHaveBeenCalledOnce();

    state.settings = {};
    syncArbiLiveOverlay();
    expect(state.hide).toHaveBeenCalled();
  });
});

describe("arbitration live tab", () => {
  function watcher(id: number) {
    return { id, send: vi.fn(), isDestroyed: vi.fn(() => false) };
  }
  const watch = (sender: ReturnType<typeof watcher>, on: boolean) =>
    state.invokers.get(ARBI_LIVE_WATCH)!({ sender }, on);

  beforeEach(() => {
    vi.useFakeTimers();
    state.create.mockClear();
    state.handlers.clear();
    state.invokers.clear();
    state.detailedAsked = [];
    state.live = null;
    state.settings = {};
    register();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("answers the opening tab with the run so far, detailed", () => {
    state.live = liveStats({ stats: undefined });
    const tab = watcher(1);
    expect(watch(tab, true)).toMatchObject({ overview: { live: true, drones: 60 }, stats: null });
    expect(state.detailedAsked).toEqual([true]);
    watch(tab, false);
  });

  it("feeds an open tab every 2 s with the overlay off, and stops once it closes", () => {
    const tab = watcher(1);
    watch(tab, true);
    state.live = liveStats();
    vi.advanceTimersByTime(2_000);
    expect(tab.send).toHaveBeenLastCalledWith(
      ARBI_LIVE_UPDATED,
      expect.objectContaining({ overview: expect.objectContaining({ drones: 60 }) }),
    );
    expect(state.create).not.toHaveBeenCalled();

    watch(tab, false);
    tab.send.mockClear();
    state.detailedAsked = [];
    vi.advanceTimersByTime(6_000);
    expect(tab.send).not.toHaveBeenCalled();
    expect(state.detailedAsked).toEqual([]);
  });

  it("tells an idle tab once, not every refresh", () => {
    const tab = watcher(1);
    watch(tab, true);
    vi.advanceTimersByTime(6_000);
    expect(tab.send).toHaveBeenCalledExactlyOnceWith(ARBI_LIVE_UPDATED, null);
    watch(tab, false);
  });

  it("drops a tab whose renderer is gone", () => {
    const tab = watcher(1);
    watch(tab, true);
    tab.isDestroyed.mockReturnValue(true);
    vi.advanceTimersByTime(2_000);
    state.detailedAsked = [];
    vi.advanceTimersByTime(4_000);
    expect(tab.send).not.toHaveBeenCalled();
    expect(state.detailedAsked).toEqual([]);
  });
});

describe("live card input", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    for (const fn of [state.send, state.setInteractive, state.returnFocus, state.autoHide]) {
      fn.mockClear();
    }
    state.visible = true;
    state.handlers.clear();
    state.live = null;
    state.settings = { arbiLiveOverlayEnabled: true, interactionHotkey: "F7" };
    register();
  });

  afterEach(() => {
    state.live = null;
    vi.advanceTimersByTime(2_000);
    state.settings = {};
    syncArbiLiveOverlay();
    vi.useRealTimers();
  });

  it("lets clicks through while live, and takes them again for the finished run", () => {
    state.live = liveStats();
    vi.advanceTimersByTime(2_000);
    expect(state.options?.neverClickThrough?.()).toBe(false);
    expect(state.send).toHaveBeenLastCalledWith(
      ARBI_SUMMARY_DATA,
      expect.objectContaining({ interaction: { interactive: false, hotkey: "F7" } }),
    );

    state.live = null;
    vi.advanceTimersByTime(2_000);
    expect(state.options?.neverClickThrough?.()).toBe(true);
    expect(state.setInteractive).toHaveBeenLastCalledWith(false);
  });

  it("follows the interaction hotkey and gives the game its focus back after", () => {
    state.live = liveStats();
    vi.advanceTimersByTime(2_000);
    expect(isArbiLiveShown()).toBe(true);

    setArbiLiveInteractive(true, { focus: true });
    expect(state.setInteractive).toHaveBeenLastCalledWith(true, { focus: true });
    expect(state.send).toHaveBeenLastCalledWith(
      ARBI_SUMMARY_DATA,
      expect.objectContaining({ interaction: { interactive: true, hotkey: "F7" } }),
    );

    // The run ends while unlocked: back to passive, focus back to the game.
    state.live = null;
    vi.advanceTimersByTime(2_000);
    expect(state.setInteractive).toHaveBeenLastCalledWith(false);
    expect(state.returnFocus).toHaveBeenCalledOnce();
  });

  it("ignores the hotkey when no live card is up", () => {
    setArbiLiveInteractive(true);
    expect(state.setInteractive).not.toHaveBeenCalled();
  });
});
