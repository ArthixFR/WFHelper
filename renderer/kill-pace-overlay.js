const preview = window.overlayPreview;
if (preview && window.overlay) {
  // Loaded in a preview frame: sample data, never IPC.
  window.killPace = {
    getThemeVars: window.overlay.getThemeVars,
    getMessages: window.overlay.getMessages,
    onThemeVars: window.overlay.onThemeVars,
    onMessages: window.overlay.onMessages,
    ready: () => {},
    close: () => {},
    moveBy: () => {},
    onData: () => () => {},
    onInteraction: () => () => {},
  };
}
const t = window.overlayI18n.t;
/** Null for a client: its log has no kills. */
let _pace = null;
let _interactive = !!preview;
let layoutEditor = null;

function el(id) {
  return document.getElementById(id);
}

function format(value) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.round(value).toLocaleString(window.overlayI18n.getLocale())
    : "—";
}

function render() {
  el("kpm").textContent = format(_pace?.recentKpm);
  el("average").textContent = t("overlay.killPace.average", { value: format(_pace?.averageKpm) });
  el("kills").textContent = t("overlay.killPace.kills", { count: format(_pace?.kills) });
  el("average-part").hidden = !_pace;
  el("kills-part").hidden = !_pace;
  // Figures from the app of the friend who hosts, not from this player's own log.
  const via = typeof _pace?.via === "string" ? _pace.via : "";
  el("via").textContent = via ? t("overlay.share.via", { name: via }) : "";
  el("via-part").hidden = !via;
  el("host-only").hidden = !!_pace;
}

function renderInteraction() {
  document.documentElement.classList.toggle("is-interactive", _interactive);
}

function renderPreview(state) {
  _pace =
    state?.previewVariant === "client"
      ? null
      : {
          kills: 1204,
          recentKpm: 412,
          averageKpm: 356,
          via: state?.previewVariant === "shared" ? "Tenno" : null,
        };
  _interactive = true;
  render();
  renderInteraction();
}

document.addEventListener("DOMContentLoaded", () => {
  let bootstrapped = false;
  const finishBootstrap = (loaded) => {
    if (!loaded || bootstrapped) return;
    bootstrapped = true;
    layoutEditor = window.installOverlayLayout({
      ...(preview ? { defaultFieldStyle: preview.config.defaultFieldStyle } : {}),
      renderPreview,
    });
    window.killPace.ready();
  };
  window.overlayTheme.bootstrapOverlayTheme(() => window.killPace.getThemeVars(), "killPace");

  el("btn-close").addEventListener("click", () => window.killPace.close());
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (preview) layoutEditor?.cancel();
    else window.killPace.close();
  });

  window.installOverlayDrag({
    isInteractive: () => !preview && _interactive,
    moveBy: (dx, dy) => window.killPace.moveBy(dx, dy),
  });

  window.killPace.onData((payload) => {
    _pace = payload && typeof payload === "object" ? payload : null;
    render();
  });
  window.killPace.onInteraction((state) => {
    _interactive = !!state?.interactive;
    renderInteraction();
  });
  window.killPace.onThemeVars((vars) => {
    window.overlayTheme.applyThemeVars(vars);
    layoutEditor?.refresh();
  });
  window.killPace.onMessages((messages) => finishBootstrap(window.overlayI18n.apply(messages)));
  window.overlayI18n.onApply(render);
  void window.overlayI18n.load(() => window.killPace.getMessages()).then(finishBootstrap);
});
