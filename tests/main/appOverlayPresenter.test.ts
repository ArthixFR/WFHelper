import { describe, expect, it, vi } from "vitest";

import { createAppOverlayPresenter } from "../../ipc/overlay/appOverlayPresenter";

function build(options: { startInteractive?: boolean } = {}) {
  const state = { exists: false, visible: false, hiddenByUnfocus: false };
  const windows = {
    createOverlayWindow: vi.fn(() => {
      state.exists = true;
      state.visible = true;
    }),
    showOverlayWindowInactive: vi.fn(() => {
      state.visible = true;
    }),
    hideOverlayWindow: vi.fn(() => {
      state.visible = false;
      state.hiddenByUnfocus = false;
    }),
    isOverlayWindowVisible: () => state.visible,
    isHiddenByUnfocus: () => state.hiddenByUnfocus,
    restoreAfterUnfocus: vi.fn(() => {
      if (!state.hiddenByUnfocus) return false;
      state.hiddenByUnfocus = false;
      state.visible = true;
      return true;
    }),
    setOverlayInteractiveMode: vi.fn(),
  };
  const deps = {
    windows,
    hasWindow: () => state.exists,
    startInteractive: () => options.startInteractive === true,
    returnFocusToGame: vi.fn(),
    onCreated: vi.fn(),
    log: { info: vi.fn() },
  };
  return { state, windows, deps, presenter: createAppOverlayPresenter(deps) };
}

describe("app overlay presenter", () => {
  it("opens passive like the other overlays, then hides on the next press", () => {
    const { windows, deps, presenter } = build();

    expect(presenter.toggle("hotkey")).toBe(true);
    expect(windows.createOverlayWindow).toHaveBeenCalledTimes(1);
    expect(deps.onCreated).toHaveBeenCalledTimes(1);
    expect(windows.setOverlayInteractiveMode).toHaveBeenLastCalledWith(false);
    expect(presenter.isInteractive()).toBe(false);

    expect(presenter.toggle("hotkey")).toBe(false);
    expect(windows.hideOverlayWindow).toHaveBeenCalled();
    expect(deps.returnFocusToGame).not.toHaveBeenCalled();
  });

  it("reuses the window it already loaded", () => {
    const { windows, deps, presenter } = build();

    presenter.toggle();
    presenter.toggle();
    presenter.toggle();
    expect(windows.createOverlayWindow).toHaveBeenCalledTimes(1);
    expect(windows.showOverlayWindowInactive).toHaveBeenCalledTimes(1);
    expect(deps.onCreated).toHaveBeenCalledTimes(1);
  });

  it("takes clicks through the interaction hotkey and hands the game focus back on hide", () => {
    const { windows, deps, presenter } = build();

    presenter.toggle();
    presenter.setInteractive(true, { focus: true });
    expect(presenter.isInteractive()).toBe(true);
    expect(windows.setOverlayInteractiveMode).toHaveBeenLastCalledWith(true, { focus: true });

    presenter.toggle();
    expect(presenter.isInteractive()).toBe(false);
    expect(windows.setOverlayInteractiveMode).toHaveBeenLastCalledWith(false);
    expect(deps.returnFocusToGame).toHaveBeenCalledTimes(1);
  });

  it("ignores the interaction hotkey while it is not on screen", () => {
    const { windows, presenter } = build();

    presenter.setInteractive(true);
    expect(presenter.isInteractive()).toBe(false);
    expect(windows.setOverlayInteractiveMode).not.toHaveBeenCalled();
  });

  it("counts an unfocus hide as shown and brings it back for interaction", () => {
    const { state, windows, presenter } = build();

    presenter.toggle();
    state.visible = false;
    state.hiddenByUnfocus = true;
    expect(presenter.isShown()).toBe(true);

    presenter.setInteractive(true);
    expect(windows.restoreAfterUnfocus).toHaveBeenCalled();
    expect(state.visible).toBe(true);
  });

  it("follows the linux setting that opens overlays interactive", () => {
    const { windows, presenter } = build({ startInteractive: true });

    presenter.toggle();
    expect(presenter.isInteractive()).toBe(true);
    expect(windows.setOverlayInteractiveMode).toHaveBeenLastCalledWith(true);
  });
});
