/** The slice of the overlay windows controller the presenter drives. */
export interface AppOverlayWindows {
  createOverlayWindow(): void;
  showOverlayWindowInactive(): void;
  hideOverlayWindow(): void;
  isOverlayWindowVisible(): boolean;
  isHiddenByUnfocus(): boolean;
  restoreAfterUnfocus(): boolean;
  setOverlayInteractiveMode(enabled: boolean, options?: { focus?: boolean }): void;
}

interface AppOverlayPresenterDeps {
  windows: AppOverlayWindows;
  hasWindow: () => boolean;
  startInteractive: () => boolean;
  returnFocusToGame: () => void;
  /** Runs after the first show of a new window, when it can take saved bounds. */
  onCreated?: () => void;
  log: { info: (...args: unknown[]) => void };
}

/** Show, hide and interaction state of the in-game app overlay, apart from Electron. */
export function createAppOverlayPresenter(deps: AppOverlayPresenterDeps) {
  const { windows } = deps;
  let interactive = false;

  function isShown(): boolean {
    return windows.isOverlayWindowVisible() || windows.isHiddenByUnfocus();
  }

  function show(source: string): void {
    interactive = deps.startInteractive();
    if (deps.hasWindow()) {
      windows.showOverlayWindowInactive();
    } else {
      windows.createOverlayWindow();
      deps.onCreated?.();
    }
    windows.setOverlayInteractiveMode(interactive);
    deps.log.info(`[AppOverlay] shown via ${source}`);
  }

  function hide(source: string): void {
    const wasInteractive = interactive;
    interactive = false;
    windows.setOverlayInteractiveMode(false);
    // Before the hide: the game only takes focus back from one of our windows.
    if (wasInteractive) deps.returnFocusToGame();
    windows.hideOverlayWindow();
    deps.log.info(`[AppOverlay] hidden via ${source}`);
  }

  function toggle(source = "unknown"): boolean {
    if (isShown()) {
      hide(source);
      return false;
    }
    show(source);
    return true;
  }

  /** Called by the interaction hotkey; the caller hands focus back to the game. */
  function setInteractive(next: boolean, options: { focus?: boolean } = {}): void {
    if (!isShown()) return;
    windows.restoreAfterUnfocus();
    interactive = next;
    windows.setOverlayInteractiveMode(next, options);
  }

  return {
    toggle,
    hide,
    isShown,
    isInteractive: () => interactive,
    setInteractive,
  };
}
