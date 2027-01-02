import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  OVERLAY_SET_SETTINGS,
  RIVEN_SET_SIMILAR_AUCTIONS,
  RIVEN_SIMILAR_AUCTIONS,
} from "../../config/shared/ipcChannels";

interface FakePair {
  visible: boolean;
  restoreAfterUnfocus: ReturnType<typeof vi.fn>;
  isOverlayWindowVisible: () => boolean;
  setOverlayInteractiveMode: ReturnType<typeof vi.fn>;
}

type SettingsHandler = (event: unknown, next: unknown) => Promise<unknown>;

const state = vi.hoisted(() => {
  const pair = () => {
    const controller = {
      visible: false,
      restoreAfterUnfocus: vi.fn(),
      isOverlayWindowVisible: () => controller.visible,
      setOverlayInteractiveMode: vi.fn(),
      positionOverlayWindow: vi.fn(),
      getAnchorMeta: () => null,
    };
    return controller;
  };
  return {
    toggle: null as ((source?: string) => void) | null,
    reward: pair(),
    planner: pair(),
    rivenVisible: false,
    rivenHiddenByUnfocus: false,
    rivenInteractive: false,
    setRivenInteractiveMode: vi.fn(),
    appOverlayShown: false,
    appOverlayInteractive: false,
    setAppOverlayInteractive: vi.fn(),
    hideAppOverlay: vi.fn(),
    lootShown: false,
    lootInteractive: false,
    setLootInteractive: vi.fn(),
    arbiLiveShown: false,
    arbiLiveInteractive: false,
    setArbiLiveInteractive: vi.fn(),
    damageCapShown: false,
    damageCapInteractive: false,
    setDamageCapInteractive: vi.fn(),
    killPaceShown: false,
    killPaceInteractive: false,
    setKillPaceInteractive: vi.fn(),
    captureFocus: vi.fn(),
    returnFocus: vi.fn(() => true),
    push: vi.fn(),
    rivenPanelSend: vi.fn(),
    broadcast: vi.fn(),
    rivenGuard: vi.fn(),
    handlerGuards: new Map<string, unknown>(),
    handlers: new Map<string, unknown>(),
    appListeners: new Map<string, (...args: unknown[]) => void>(),
    savedSettings: {} as Record<string, unknown>,
  };
});

vi.mock("electron", () => ({
  app: {
    on: (event: string, listener: (...args: unknown[]) => void) =>
      state.appListeners.set(event, listener),
    getAppPath: () => "D:/app",
    getVersion: () => "0.0.0",
  },
  BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
  screen: {},
}));
vi.mock("../../services/logger", () => ({ withScope: () => ({ info: vi.fn(), warn: vi.fn() }) }));
vi.mock("../../ipc/overlay/editorIpc", () => ({ registerOverlayEditor: vi.fn() }));
vi.mock("../../ipc/ipcSecurity", () => ({
  assertLocalizedOverlaySender: vi.fn(),
  assertMainRendererSender: vi.fn(),
  assertOverlayRendererSender: vi.fn(),
  assertRivenOverlayRendererSender: state.rivenGuard,
  handleAuthorized: (channel: string, guard: unknown, handler: unknown) => {
    state.handlerGuards.set(channel, guard);
    state.handlers.set(channel, handler);
  },
  onAuthorized: vi.fn(),
}));
vi.mock("../../ipc/overlayI18n", () => ({ overlayMessages: vi.fn(), setOverlayLocale: vi.fn() }));
vi.mock("../../ipc/trayIpc", () => ({
  createTray: vi.fn(),
  destroyTray: vi.fn(),
  isTrayActive: vi.fn(),
}));
vi.mock("../../ipc/hotkeyRegistry", () => ({
  disposeAppHotkeys: vi.fn(),
  overlayHotkeyBackend: {},
}));
vi.mock("../../ipc/overlay/settings", () => ({
  createOverlaySettingsController: (options: {
    onToggleOverlayInteractionMode: (source?: string) => void;
  }) => {
    state.toggle = options.onToggleOverlayInteractionMode;
    return {
      saveOverlaySettings: vi.fn(),
      loadOverlaySettings: () => state.savedSettings,
      registerOverlayHotkey: vi.fn(),
      setOverlaySettingsWithLifecycle: async (next: Record<string, unknown>) => {
        const ctx = (await import("../../ipc/context")).default;
        ctx.overlaySettings = { ...ctx.overlaySettings, ...next };
        return ctx.overlaySettings;
      },
    };
  },
}));
vi.mock("../../ipc/overlay/windows", () => ({ moveOverlayWindowBy: vi.fn() }));
vi.mock("../../ipc/popoutIpc", () => ({ broadcastToRenderers: state.broadcast }));
vi.mock("../../ipc/overlay/zOrder", () => ({ returnFocusToWarframe: state.returnFocus }));
vi.mock("../../ipc/tradeNotificationIpc", () => ({
  getTradeNotificationPlacementRect: vi.fn(),
  hideTradeNotification: vi.fn(),
}));
vi.mock("../../services/atomicFile", () => ({ writeFileAtomicSync: vi.fn() }));
vi.mock("../../services/userDataPath", () => ({ userDataPath: () => "D:/fixture/overlay.json" }));
vi.mock("../../services/acceleratorVk", () => ({
  matchesAcceleratorInput: (accelerator: string, input: { key: string }) =>
    accelerator === input.key,
}));
vi.mock("../../services/eeLogPath", () => ({ resolveWarframeUiScale: vi.fn() }));
vi.mock("../../services/warframeStatus", () => ({ captureWarframeFocus: state.captureFocus }));
vi.mock("../../services/warframeLifecycle", () => ({ configureWarframeLifecycle: vi.fn() }));
vi.mock("../../ipc/rivenOverlayIpc", () => ({
  isAnyRivenWindowVisible: () => state.rivenVisible,
  restoreRivenAfterUnfocus: () => {
    if (!state.rivenHiddenByUnfocus) return;
    state.rivenHiddenByUnfocus = false;
    state.rivenVisible = true;
  },
  isRivenInteractiveMode: () => state.rivenInteractive,
  setRivenInteractiveMode: state.setRivenInteractiveMode,
  onRivenManualRescan: vi.fn(),
  configureOverlaySettingsPersistence: vi.fn(),
  positionRivenOverlayWindows: vi.fn(),
  forEachRivenWindow: (fn: (win: { webContents: { send: unknown } }) => void) =>
    fn({ webContents: { send: state.rivenPanelSend } }),
  register: vi.fn(),
}));
vi.mock("../../ipc/rewardOverlayIpc", () => ({
  rewardWindowsController: state.reward,
  plannerWindowsController: state.planner,
  pushOverlayInteractionMode: state.push,
  configureOverlaySettingsPersistence: vi.fn(),
  register: vi.fn(),
}));
vi.mock("../../ipc/arbiOverlayIpc", () => ({
  configureOverlaySettingsPersistence: vi.fn(),
  hideArbiSummaryUnlessLive: vi.fn(),
  syncArbiLiveOverlay: vi.fn(),
  isArbiSummaryWindow: () => false,
  isArbiLiveShown: () => state.arbiLiveShown,
  isArbiLiveInteractive: () => state.arbiLiveInteractive,
  setArbiLiveInteractive: state.setArbiLiveInteractive,
  register: vi.fn(),
}));
vi.mock("../../ipc/appOverlayIpc", () => ({
  isAppOverlayShown: () => state.appOverlayShown,
  isAppOverlayInteractive: () => state.appOverlayInteractive,
  setAppOverlayInteractive: state.setAppOverlayInteractive,
  hideAppOverlay: state.hideAppOverlay,
  toggleAppOverlay: vi.fn(),
  register: vi.fn(),
}));
vi.mock("../../ipc/lootRotationOverlayIpc", () => ({
  isLootRotationShown: () => state.lootShown,
  isLootRotationInteractive: () => state.lootInteractive,
  isLootRotationWindow: () => false,
  setLootRotationInteractive: state.setLootInteractive,
  applyLootRotationSettings: vi.fn(),
  sendToLootRotationWindow: vi.fn(),
  configureOverlaySettingsPersistence: vi.fn(),
  positionLootRotationWindow: vi.fn(),
  getLootRotationPlacementRect: vi.fn(),
  register: vi.fn(),
}));
vi.mock("../../ipc/damageCapOverlayIpc", () => ({
  isDamageCapShown: () => state.damageCapShown,
  isDamageCapInteractive: () => state.damageCapInteractive,
  isDamageCapWindow: () => false,
  setDamageCapInteractive: state.setDamageCapInteractive,
  hideDamageCap: vi.fn(),
  sendToDamageCapWindow: vi.fn(),
  configureOverlaySettingsPersistence: vi.fn(),
  positionDamageCapWindow: vi.fn(),
  getDamageCapPlacementRect: vi.fn(),
  register: vi.fn(),
}));
vi.mock("../../ipc/killPaceOverlayIpc", () => ({
  isKillPaceShown: () => state.killPaceShown,
  isKillPaceInteractive: () => state.killPaceInteractive,
  isKillPaceWindow: () => false,
  setKillPaceInteractive: state.setKillPaceInteractive,
  toggleKillPace: vi.fn(),
  syncKillPaceOverlay: vi.fn(),
  sendToKillPaceWindow: vi.fn(),
  configureOverlaySettingsPersistence: vi.fn(),
  positionKillPaceWindow: vi.fn(),
  getKillPacePlacementRect: vi.fn(),
  register: vi.fn(),
}));
vi.mock("../../services/arbiRunTracker", () => ({ setArbiTrackingEnabled: vi.fn() }));
vi.mock("../../services/profitTakerTracker", () => ({ setPtTrackingEnabled: vi.fn() }));
vi.mock("../../services/missionRewards", () => ({ setTrackingEnabled: vi.fn() }));
vi.mock("../../services/wfmPresence", () => ({ setOptions: vi.fn() }));
vi.mock("../../services/inventorySync", () => ({ apply: vi.fn() }));
vi.mock("../../services/rewardScanDebug", () => ({ setOcrDebugDumpsEnabled: vi.fn() }));
vi.mock("../../ipc/mainWindowZoom", () => ({ applyMainWindowZoom: vi.fn() }));
vi.mock("../../ipc/context", () => ({
  default: {
    overlayWindow: { isDestroyed: () => false },
    plannerOverlayWindow: { isDestroyed: () => false },
    rivenOverlayLeftWindow: { isDestroyed: () => false, webContents: { id: -1 } },
    rivenOverlayRightWindow: null,
    overlayInteractiveMode: false,
    overlaySettings: {} as Record<string, unknown>,
  },
}));

import ctx from "../../ipc/context";
import { loadOverlaySettings, register, toggleOverlayInteractionMode } from "../../ipc/overlayIpc";

const pair = [state.reward, state.planner] as FakePair[];

beforeEach(() => {
  for (const controller of pair) {
    controller.visible = false;
    controller.setOverlayInteractiveMode.mockClear();
  }
  state.rivenVisible = false;
  state.rivenHiddenByUnfocus = false;
  state.rivenInteractive = false;
  state.setRivenInteractiveMode.mockClear();
  state.appOverlayShown = false;
  state.appOverlayInteractive = false;
  state.setAppOverlayInteractive.mockClear();
  state.lootShown = false;
  state.lootInteractive = false;
  state.setLootInteractive.mockClear();
  state.arbiLiveShown = false;
  state.arbiLiveInteractive = false;
  state.setArbiLiveInteractive.mockClear();
  state.damageCapShown = false;
  state.damageCapInteractive = false;
  state.setDamageCapInteractive.mockClear();
  state.killPaceShown = false;
  state.killPaceInteractive = false;
  state.setKillPaceInteractive.mockClear();
  state.captureFocus.mockClear();
  state.returnFocus.mockClear();
  ctx.overlayInteractiveMode = false;
});

describe("overlay interaction hotkey", () => {
  it("focuses the overlays it turns interactive, and only then", () => {
    state.reward.visible = true;

    state.toggle!("hotkey");

    expect(ctx.overlayInteractiveMode).toBe(true);
    expect(state.captureFocus).toHaveBeenCalledOnce();
    expect(state.reward.setOverlayInteractiveMode).toHaveBeenCalledWith(true, { focus: true });
    expect(state.returnFocus).not.toHaveBeenCalled();
  });

  // setFocusable(false) hands the foreground down the z-order, so the return to
  // the game has to come after it or that hand-off undoes it.
  it("hands focus back to the game after the overlays went passive", () => {
    state.reward.visible = true;
    ctx.overlayInteractiveMode = true;

    state.toggle!("hotkey");

    expect(ctx.overlayInteractiveMode).toBe(false);
    expect(state.returnFocus).toHaveBeenCalledOnce();
    expect(state.returnFocus.mock.invocationCallOrder[0]).toBeGreaterThan(
      state.reward.setOverlayInteractiveMode.mock.invocationCallOrder.at(-1)!,
    );
  });

  it("a riven-only toggle leaves the hidden reward pair passive", () => {
    state.rivenVisible = true;

    state.toggle!("hotkey");

    expect(state.setRivenInteractiveMode).toHaveBeenCalledWith(true);
    expect(ctx.overlayInteractiveMode).toBe(false);
    for (const controller of pair) {
      expect(controller.setOverlayInteractiveMode).not.toHaveBeenCalled();
    }
  });

  it("brings riven panels hidden for unfocus back interactive", () => {
    state.rivenHiddenByUnfocus = true;

    state.toggle!("hotkey");

    expect(state.rivenVisible).toBe(true);
    expect(state.setRivenInteractiveMode).toHaveBeenCalledWith(true);
  });

  it("takes the app overlay interactive and back on its own", () => {
    state.appOverlayShown = true;

    expect(toggleOverlayInteractionMode("hotkey")).toBe(true);
    expect(state.captureFocus).toHaveBeenCalledOnce();
    expect(state.setAppOverlayInteractive).toHaveBeenCalledWith(true, { focus: true });
    expect(ctx.overlayInteractiveMode).toBe(false);

    state.appOverlayInteractive = true;
    expect(toggleOverlayInteractionMode("hotkey")).toBe(false);
    expect(state.setAppOverlayInteractive).toHaveBeenLastCalledWith(false, { focus: true });
    expect(state.returnFocus).toHaveBeenCalledOnce();
  });

  it("follows the reward overlay and leaves it the focus when both are up", () => {
    state.appOverlayShown = true;
    state.reward.visible = true;

    state.toggle!("hotkey");

    expect(state.reward.setOverlayInteractiveMode).toHaveBeenCalledWith(true, { focus: true });
    expect(state.setAppOverlayInteractive).toHaveBeenCalledWith(true, { focus: false });
  });

  it("takes the loot rotation card interactive and back when it is alone", () => {
    state.lootShown = true;

    expect(toggleOverlayInteractionMode("hotkey")).toBe(true);
    expect(state.setLootInteractive).toHaveBeenCalledWith(true, { focus: true });
    expect(ctx.overlayInteractiveMode).toBe(false);

    state.lootInteractive = true;
    expect(toggleOverlayInteractionMode("hotkey")).toBe(false);
    expect(state.setLootInteractive).toHaveBeenLastCalledWith(false, { focus: true });
    expect(state.returnFocus).toHaveBeenCalledOnce();
  });

  it("takes the live arbitration card interactive and back when it is alone", () => {
    state.arbiLiveShown = true;

    expect(toggleOverlayInteractionMode("hotkey")).toBe(true);
    expect(state.setArbiLiveInteractive).toHaveBeenCalledWith(true, { focus: true });

    state.arbiLiveInteractive = true;
    expect(toggleOverlayInteractionMode("hotkey")).toBe(false);
    expect(state.setArbiLiveInteractive).toHaveBeenLastCalledWith(false, { focus: true });
    expect(state.returnFocus).toHaveBeenCalledOnce();
  });

  it("follows the loot card and leaves it the focus when the live card is up too", () => {
    state.lootShown = true;
    state.arbiLiveShown = true;

    expect(toggleOverlayInteractionMode("hotkey")).toBe(true);
    expect(state.setLootInteractive).toHaveBeenCalledWith(true, { focus: true });
    expect(state.setArbiLiveInteractive).toHaveBeenCalledWith(true, { focus: false });
  });

  it("leaves the focus to the app overlay when the loot card is up too", () => {
    state.lootShown = true;
    state.appOverlayShown = true;

    state.toggle!("hotkey");

    expect(state.setAppOverlayInteractive).toHaveBeenCalledWith(true, { focus: true });
    expect(state.setLootInteractive).toHaveBeenCalledWith(true, { focus: false });
  });

  it("takes the damage cap card interactive and back when it is alone", () => {
    state.damageCapShown = true;

    expect(toggleOverlayInteractionMode("hotkey")).toBe(true);
    expect(state.setDamageCapInteractive).toHaveBeenCalledWith(true, { focus: true });

    state.damageCapInteractive = true;
    expect(toggleOverlayInteractionMode("hotkey")).toBe(false);
    expect(state.setDamageCapInteractive).toHaveBeenLastCalledWith(false, { focus: true });
    expect(state.returnFocus).toHaveBeenCalledOnce();
  });

  it("follows the loot card and leaves it the focus when the damage cap card is up too", () => {
    state.lootShown = true;
    state.damageCapShown = true;

    expect(toggleOverlayInteractionMode("hotkey")).toBe(true);
    expect(state.setLootInteractive).toHaveBeenCalledWith(true, { focus: true });
    expect(state.setDamageCapInteractive).toHaveBeenCalledWith(true, { focus: false });
  });

  it("takes the live KPM card interactive and back, with the focus only when it is alone", () => {
    state.killPaceShown = true;

    expect(toggleOverlayInteractionMode("hotkey")).toBe(true);
    expect(state.setKillPaceInteractive).toHaveBeenCalledWith(true, { focus: true });

    state.killPaceInteractive = true;
    expect(toggleOverlayInteractionMode("hotkey")).toBe(false);
    expect(state.setKillPaceInteractive).toHaveBeenLastCalledWith(false, { focus: true });
    expect(state.returnFocus).toHaveBeenCalledOnce();

    state.killPaceInteractive = false;
    state.damageCapShown = true;
    expect(toggleOverlayInteractionMode("hotkey")).toBe(true);
    expect(state.setDamageCapInteractive).toHaveBeenCalledWith(true, { focus: true });
    expect(state.setKillPaceInteractive).toHaveBeenLastCalledWith(true, { focus: false });
  });

  it("does nothing while no overlay is on screen", () => {
    expect(toggleOverlayInteractionMode("hotkey")).toBeNull();

    expect(state.captureFocus).not.toHaveBeenCalled();
    expect(state.returnFocus).not.toHaveBeenCalled();
    expect(ctx.overlayInteractiveMode).toBe(false);
  });
});

// The game-only keyboard hook goes quiet once an overlay holds the focus, so
// the focused overlay window itself has to catch the hotkey to go passive.
describe("overlay interaction hotkey from a focused overlay window", () => {
  const realPlatform = process.platform;
  type InputListener = (event: { preventDefault: () => void }, input: unknown) => void;
  const ctxWindows = ctx as { appOverlayWindow?: unknown };

  const attachWindow = () => {
    let listener: InputListener | null = null;
    const win = {
      isFocused: () => true,
      webContents: {
        id: 1,
        on: (_event: string, fn: InputListener) => {
          listener = fn;
        },
      },
    };
    state.appListeners.get("browser-window-created")!({}, win);
    const press = (key: string) =>
      listener!({ preventDefault: vi.fn() }, { type: "keyDown", isAutoRepeat: false, key });
    return { win, press };
  };

  beforeAll(() => {
    Object.defineProperty(process, "platform", { value: "win32", configurable: true });
    register();
    Object.defineProperty(process, "platform", { value: realPlatform, configurable: true });
  });

  beforeEach(() => {
    ctx.overlaySettings = {
      interactionHotkeyEnabled: true,
      interactionHotkey: "F7",
    } as typeof ctx.overlaySettings;
    state.appOverlayShown = true;
    state.appOverlayInteractive = true;
  });

  afterEach(() => {
    ctxWindows.appOverlayWindow = null;
  });

  it("turns the app overlay passive from its own focused window", () => {
    const { win, press } = attachWindow();
    ctxWindows.appOverlayWindow = win;

    press("F7");

    expect(state.setAppOverlayInteractive).toHaveBeenCalledWith(false, { focus: true });
    expect(state.returnFocus).toHaveBeenCalledOnce();
  });

  it("ignores the hotkey in a window that is not an overlay", () => {
    const { press } = attachWindow();

    press("F7");

    expect(state.setAppOverlayInteractive).not.toHaveBeenCalled();
  });
});

describe("overlay interaction launch flag", () => {
  it("runs the same toggle as the interaction hotkey", () => {
    expect(toggleOverlayInteractionMode).toBe(state.toggle);
  });

  it("reports the mode the overlays on screen switched to", () => {
    state.reward.visible = true;

    expect(toggleOverlayInteractionMode("launch-flag")).toBe(true);
    expect(toggleOverlayInteractionMode("launch-flag")).toBe(false);
  });
});

describe("linux interactive overlay setting", () => {
  const realPlatform = process.platform;
  let saveSettings: SettingsHandler;

  const setPlatform = (value: string) =>
    Object.defineProperty(process, "platform", { value, configurable: true });

  beforeAll(() => {
    register();
    saveSettings = state.handlers.get(OVERLAY_SET_SETTINGS) as SettingsHandler;
  });

  beforeEach(() => {
    setPlatform("linux");
    ctx.overlaySettings = {} as typeof ctx.overlaySettings;
    state.push.mockClear();
  });

  afterEach(() => {
    setPlatform(realPlatform);
  });

  it("switches the open overlays both ways without taking focus", async () => {
    state.reward.visible = true;

    await saveSettings({}, { linuxOverlaysInteractive: true });

    expect(ctx.overlayInteractiveMode).toBe(true);
    for (const controller of pair) {
      expect(controller.setOverlayInteractiveMode).toHaveBeenCalledExactlyOnceWith(true, {
        focus: false,
      });
    }
    expect(state.setRivenInteractiveMode).toHaveBeenCalledExactlyOnceWith(true, { focus: false });
    expect(state.push).toHaveBeenCalledOnce();

    await saveSettings({}, { linuxOverlaysInteractive: false });

    expect(ctx.overlayInteractiveMode).toBe(false);
    expect(state.reward.setOverlayInteractiveMode).toHaveBeenLastCalledWith(false, {
      focus: false,
    });
    expect(state.setRivenInteractiveMode).toHaveBeenLastCalledWith(false, { focus: false });
    expect(state.captureFocus).not.toHaveBeenCalled();
    expect(state.returnFocus).not.toHaveBeenCalled();
  });

  it("leaves the overlays alone when a save keeps the setting", async () => {
    ctx.overlaySettings = { linuxOverlaysInteractive: true } as typeof ctx.overlaySettings;

    await saveSettings({}, { linuxOverlaysInteractive: true, overlayScale: 1 });

    for (const controller of pair)
      expect(controller.setOverlayInteractiveMode).not.toHaveBeenCalled();
    expect(state.setRivenInteractiveMode).not.toHaveBeenCalled();
  });

  // The planner is pre-warmed before any overlay opens; a stale passive mode there
  // makes X11 rebuild it on its first show.
  it("starts in the saved mode before the first overlay opens", () => {
    state.savedSettings = { linuxOverlaysInteractive: true };

    loadOverlaySettings();
    expect(ctx.overlayInteractiveMode).toBe(true);

    setPlatform("win32");
    loadOverlaySettings();
    expect(ctx.overlayInteractiveMode).toBe(false);
    state.savedSettings = {};
  });

  it("does nothing on Windows", async () => {
    setPlatform("win32");

    await saveSettings({}, { linuxOverlaysInteractive: true });

    expect(ctx.overlayInteractiveMode).toBe(false);
    for (const controller of pair)
      expect(controller.setOverlayInteractiveMode).not.toHaveBeenCalled();
    expect(state.setRivenInteractiveMode).not.toHaveBeenCalled();
  });
});

describe("riven similar auctions setting", () => {
  let saveSettings: SettingsHandler;
  let setFromOverlay: SettingsHandler;

  beforeAll(() => {
    if (!state.handlers.has(OVERLAY_SET_SETTINGS)) register();
    saveSettings = state.handlers.get(OVERLAY_SET_SETTINGS) as SettingsHandler;
    setFromOverlay = state.handlers.get(RIVEN_SET_SIMILAR_AUCTIONS) as SettingsHandler;
  });

  beforeEach(() => {
    ctx.overlaySettings = { rivenSimilarAuctionsShown: true } as typeof ctx.overlaySettings;
    state.rivenPanelSend.mockClear();
    state.broadcast.mockClear();
  });

  it("only the riven overlay may set it, and only to a boolean", async () => {
    expect(state.handlerGuards.get(RIVEN_SET_SIMILAR_AUCTIONS)).toBe(state.rivenGuard);
    for (const invalid of ["false", 0, 1, null, undefined, {}]) {
      await expect(setFromOverlay({}, invalid)).rejects.toThrow(/boolean/);
    }
    expect(ctx.overlaySettings.rivenSimilarAuctionsShown).toBe(true);
    expect(state.rivenPanelSend).not.toHaveBeenCalled();
    expect(state.broadcast).not.toHaveBeenCalled();
  });

  it("saves the overlay's flip and pushes it to every window", async () => {
    await expect(setFromOverlay({}, false)).resolves.toBe(false);

    expect(ctx.overlaySettings.rivenSimilarAuctionsShown).toBe(false);
    expect(state.rivenPanelSend).toHaveBeenCalledExactlyOnceWith(RIVEN_SIMILAR_AUCTIONS, false);
    expect(state.broadcast).toHaveBeenCalledExactlyOnceWith(RIVEN_SIMILAR_AUCTIONS, false);
  });

  it("pushes a change saved from the main window, and only a change", async () => {
    await setFromOverlay({}, true);
    state.rivenPanelSend.mockClear();
    state.broadcast.mockClear();

    await saveSettings({}, { rivenSimilarAuctionsShown: true, overlayScale: 1 });
    expect(state.rivenPanelSend).not.toHaveBeenCalled();
    expect(state.broadcast).not.toHaveBeenCalled();

    await saveSettings({}, { rivenSimilarAuctionsShown: false });
    expect(state.rivenPanelSend).toHaveBeenCalledExactlyOnceWith(RIVEN_SIMILAR_AUCTIONS, false);
    expect(state.broadcast).toHaveBeenCalledExactlyOnceWith(RIVEN_SIMILAR_AUCTIONS, false);
  });
  it("pushes a save that undoes a flip the windows already got", async () => {
    await setFromOverlay({}, false);
    state.rivenPanelSend.mockClear();
    state.broadcast.mockClear();
    // A full-form save queued before the flip still carries the old value.
    ctx.overlaySettings = { rivenSimilarAuctionsShown: true } as typeof ctx.overlaySettings;

    await saveSettings({}, { rivenSimilarAuctionsShown: true });
    expect(state.rivenPanelSend).toHaveBeenCalledExactlyOnceWith(RIVEN_SIMILAR_AUCTIONS, true);
    expect(state.broadcast).toHaveBeenCalledExactlyOnceWith(RIVEN_SIMILAR_AUCTIONS, true);
  });
});
