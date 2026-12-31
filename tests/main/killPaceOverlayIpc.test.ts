import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { KILL_PACE_CLOSE, KILL_PACE_DATA } from "../../config/shared/ipcChannels";
import type { LiveMission } from "../../services/killPace";

const state = vi.hoisted(() => ({
  visible: false,
  mission: null as LiveMission | null,
  arbi: null as object | null,
  settings: {} as Record<string, unknown>,
  handlers: new Map<string, (event: { sender: { id: number } }) => void>(),
  create: vi.fn(),
  hide: vi.fn(),
  send: vi.fn(),
  setInteractive: vi.fn(),
  returnFocus: vi.fn(),
}));

vi.mock("electron", () => ({ app: { getAppPath: () => "D:/app" }, BrowserWindow: {}, screen: {} }));
vi.mock("../../services/logger", () => ({ withScope: () => ({ info: vi.fn(), warn: vi.fn() }) }));
vi.mock("../../services/windowSecurity", () => ({ hardenBrowserWindowNavigation: vi.fn() }));
vi.mock("../../services/missionStats", () => ({ liveMission: () => state.mission }));
vi.mock("../../services/arbiRunTracker", () => ({ getLiveArbiStats: () => state.arbi }));
vi.mock("../../ipc/context", () => ({
  default: {
    killPaceWindow: null,
    get overlaySettings() {
      return state.settings;
    },
  },
}));
vi.mock("../../ipc/ipcSecurity", () => ({
  assertKillPaceSender: vi.fn(),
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
  createOverlayWindowsController: () => ({
    isOverlayWindowVisible: () => state.visible,
    isHiddenByUnfocus: () => false,
    restoreAfterUnfocus: vi.fn(),
    markRendererReady: vi.fn(),
    setOverlayInteractiveMode: state.setInteractive,
    sendOverlayEvent: state.send,
    createOverlayWindow: state.create.mockImplementation(() => {
      state.visible = true;
    }),
    hideOverlayWindow: state.hide.mockImplementation(() => {
      state.visible = false;
    }),
  }),
}));

import {
  isKillPaceShown,
  register,
  setKillPaceInteractive,
  syncKillPaceOverlay,
  toggleKillPace,
} from "../../ipc/killPaceOverlayIpc";

const PACE = { kills: 300, recentKpm: 240, averageKpm: 180 };

function mission(overrides: Partial<LiveMission> = {}): LiveMission {
  return { id: 1, missionType: "MT_SURVIVAL", pace: PACE, fighting: true, ...overrides };
}

const spy = (id = 1) => mission({ id, missionType: "MT_INTEL", fighting: false });
const tick = () => vi.advanceTimersByTime(2_000);

describe("live KPM overlay", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    for (const fn of [state.create, state.hide, state.send, state.returnFocus]) fn.mockClear();
    state.visible = false;
    state.mission = null;
    state.arbi = null;
    state.settings = { killPaceOverlayEnabled: true };
    state.handlers.clear();
    register();
  });

  afterEach(() => {
    state.settings = {};
    syncKillPaceOverlay();
    vi.useRealTimers();
  });

  it("stays off until its setting is on, and goes with it", () => {
    state.settings = {};
    syncKillPaceOverlay();
    state.mission = mission();
    tick();
    toggleKillPace();
    expect(state.create).not.toHaveBeenCalled();

    state.settings = { killPaceOverlayEnabled: true };
    syncKillPaceOverlay();
    tick();
    expect(isKillPaceShown()).toBe(true);

    state.settings = {};
    syncKillPaceOverlay();
    expect(isKillPaceShown()).toBe(false);
  });

  it("follows the pace every 2 s and leaves with the mission", () => {
    state.mission = mission();
    tick();
    expect(state.create).toHaveBeenCalledOnce();
    expect(state.send).toHaveBeenLastCalledWith(KILL_PACE_DATA, { ...PACE, shared: false });

    state.mission = mission({ pace: { ...PACE, recentKpm: 300 } });
    tick();
    expect(state.create).toHaveBeenCalledOnce();
    expect(state.send).toHaveBeenLastCalledWith(KILL_PACE_DATA, {
      ...PACE,
      recentKpm: 300,
      shared: false,
    });

    state.mission = null;
    tick();
    expect(isKillPaceShown()).toBe(false);
  });

  it("leaves out a client, a mode without a fight and the live arbitration card's runs", () => {
    state.mission = mission({ pace: null });
    tick();
    state.mission = spy();
    tick();
    state.mission = mission();
    state.arbi = { hostTelemetry: true };
    state.settings = { killPaceOverlayEnabled: true, arbiLiveOverlayEnabled: true };
    tick();
    expect(state.create).not.toHaveBeenCalled();

    // Without that card, the arbitration has no other KPM.
    state.settings = { killPaceOverlayEnabled: true };
    tick();
    expect(state.create).toHaveBeenCalledOnce();
  });

  it("shows in every mode once asked to, but not without a pace nor beside the live card", () => {
    state.settings = { killPaceOverlayEnabled: true, killPaceAlwaysShown: true };
    state.mission = mission({ id: 1, missionType: "MT_INTEL", fighting: false, pace: null });
    tick();
    state.mission = spy();
    state.arbi = { hostTelemetry: true };
    state.settings = { ...state.settings, arbiLiveOverlayEnabled: true };
    tick();
    expect(state.create).not.toHaveBeenCalled();

    state.arbi = null;
    tick();
    expect(isKillPaceShown()).toBe(true);

    // The hotkey still hides it, for that mission alone.
    toggleKillPace();
    tick();
    expect(isKillPaceShown()).toBe(false);
    state.mission = spy(2);
    tick();
    expect(isKillPaceShown()).toBe(true);

    // Turned off, the card leaves the mission going on.
    state.settings = { killPaceOverlayEnabled: true };
    tick();
    expect(isKillPaceShown()).toBe(false);
  });

  it("shows on the hotkey in a mode that leaves it out, for that mission alone", () => {
    state.mission = spy();
    toggleKillPace();
    expect(isKillPaceShown()).toBe(true);
    tick();
    expect(isKillPaceShown()).toBe(true);

    state.mission = spy(2);
    tick();
    expect(isKillPaceShown()).toBe(false);
  });

  it("hides on the hotkey until the next mission, and comes back on a second press", () => {
    state.mission = mission();
    tick();
    toggleKillPace();
    tick();
    expect(isKillPaceShown()).toBe(false);
    toggleKillPace();
    expect(isKillPaceShown()).toBe(true);
    toggleKillPace();

    state.mission = mission({ id: 2 });
    tick();
    expect(isKillPaceShown()).toBe(true);
  });

  it("shows a client the card only on the hotkey, with no figures", () => {
    state.mission = mission({ pace: null });
    tick();
    expect(state.create).not.toHaveBeenCalled();

    toggleKillPace();
    expect(isKillPaceShown()).toBe(true);
    expect(state.send).toHaveBeenLastCalledWith(KILL_PACE_DATA, null);
  });

  it("does nothing on the hotkey between missions", () => {
    toggleKillPace();
    expect(state.create).not.toHaveBeenCalled();
  });

  it("stays closed for the mission from its button, and hands the focus back first", () => {
    state.mission = mission();
    tick();
    setKillPaceInteractive(true);
    state.handlers.get(KILL_PACE_CLOSE)!({ sender: { id: 1 } });
    expect(state.returnFocus).toHaveBeenCalledOnce();
    expect(state.returnFocus.mock.invocationCallOrder[0]).toBeLessThan(
      state.hide.mock.invocationCallOrder[0]!,
    );
    tick();
    expect(isKillPaceShown()).toBe(false);
  });
});
