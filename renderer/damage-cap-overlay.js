const preview = window.overlayPreview;
if (preview && window.overlay) {
  // Loaded in a preview frame: sample data, never IPC.
  window.damageCap = {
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
const DAMAGE_CAP = 2147483647;
let _payload = null;
let _interaction = { interactive: !!preview, hotkey: "" };
let _lastTopHitAt = null;
let layoutEditor = null;

function el(id) {
  return document.getElementById(id);
}

// Literal keys only: the i18n check looks for each one in the overlay sources.
const DAMAGE_TYPE_KEYS = {
  impact: "pt.element.impact",
  puncture: "pt.element.puncture",
  slash: "pt.element.slash",
  freeze: "pt.element.cold",
  fire: "pt.element.heat",
  poison: "pt.element.toxin",
  electricity: "pt.element.electric",
  gas: "pt.element.gas",
  viral: "pt.element.viral",
  magnetic: "pt.element.magnetic",
  radiation: "pt.element.radiation",
  corrosive: "pt.element.corrosive",
  explosion: "pt.element.blast",
};

function damageTypeLabel(key) {
  if (!key) return "";
  const i18nKey = DAMAGE_TYPE_KEYS[key];
  if (i18nKey) return t(i18nKey);
  return key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, " ");
}

/** 344416000000 -> "344 B" (or the locale's short form). */
function formatDamage(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "";
  const locale = window.overlayI18n.getLocale();
  return value.toLocaleString(locale, {
    notation: "compact",
    maximumFractionDigits: value >= 1e12 ? 2 : 1,
  });
}

/** A hit the log only shows went past the cap reads "≥ 2.1B". */
function formatHitDamage(value, exact) {
  const text = formatDamage(value);
  return text && (exact === false || value <= DAMAGE_CAP) ? `≥ ${text}` : text;
}

function capMultiple(value) {
  if (typeof value !== "number" || value <= DAMAGE_CAP) return "";
  const locale = window.overlayI18n.getLocale();
  const ratio = value / DAMAGE_CAP;
  return `×${ratio.toLocaleString(locale, { maximumFractionDigits: ratio >= 10 ? 0 : 1 })}`;
}

function render() {
  const data = _payload;
  if (!data) return;
  el("node").textContent = data.node || t("overlay.arbi.unknownNode");
  el("count").textContent = t("overlay.damageCap.count", { count: data.count ?? 0 });
  const record = formatHitDamage(data.maxBase, data.maxBase > DAMAGE_CAP);
  el("record").textContent = record
    ? `${t("overlay.damageCap.record", { value: record })} ${capMultiple(data.maxBase)}`.trim()
    : "";
  el("record").title = t("overlay.damageCap.partial");

  const hits = Array.isArray(data.hits) ? data.hits : [];
  const list = el("hits");
  list.replaceChildren();
  const topAt = hits[0]?.at ?? null;
  hits.forEach((hit, index) => {
    const row = document.createElement("li");
    if (index === 0 && topAt !== _lastTopHitAt) row.classList.add("is-new");
    const damage = document.createElement("span");
    damage.className = "hit-damage";
    damage.dataset.rewardField = "hitDamage";
    damage.textContent = formatHitDamage(hit.base, hit.exact);
    damage.title = hit.exact === false ? t("overlay.damageCap.inexact") : capMultiple(hit.base);
    const source = document.createElement("span");
    source.className = "hit-source";
    source.dataset.rewardField = "hitSource";
    source.textContent = hit.sourceLabel || "?";
    source.title = hit.sourceLabel || "";
    const who = document.createElement("span");
    who.className = "hit-who";
    who.append(source);
    // A teammate's hit, from the host's log or their own app: name who dealt it.
    if (hit.mine === false && hit.player) {
      const player = document.createElement("span");
      player.className = "hit-player";
      player.dataset.rewardField = "hitPlayer";
      const name = document.createElement("span");
      name.className = "hit-player-name";
      name.textContent = hit.player;
      player.append(name);
      if (hit.sharedBy) {
        // Inside the field, so it takes the colour, size and place given to the name.
        const mark = document.createElement("i");
        mark.className = "shared-mark";
        player.append(mark);
      }
      who.append(player);
    }
    const type = document.createElement("span");
    type.className = "hit-type";
    type.dataset.rewardField = "hitType";
    type.textContent = damageTypeLabel(hit.damageType);
    row.append(damage, who, type);
    list.append(row);
  });
  _lastTopHitAt = topAt;
}

function renderInteraction() {
  const { interactive, hotkey } = _interaction;
  document.documentElement.classList.toggle("is-interactive", !!interactive);
  el("hint").textContent = interactive
    ? t("overlay.hint.dragToMove")
    : hotkey
      ? t("overlay.hint.interact", { hotkey })
      : "";
}

// The editor has one variant: a mission with a few capped hits.
function previewPayload() {
  const now = Date.now();
  return {
    node: "Mot (Void)",
    count: 9,
    maxBase: 344416000000,
    hits: [
      { at: now, base: 177865000000, damageType: "gas", sourceLabel: "Nautilus Prime" },
      {
        at: now - 1,
        base: 8055630000,
        damageType: "explosion",
        sourceLabel: "Nova Prime",
        player: "Teammate",
        mine: false,
        sharedBy: "Teammate",
      },
      { at: now - 2, base: 344416000000, damageType: "electricity", sourceLabel: "Nautilus Prime" },
    ],
  };
}

function renderPreview() {
  _payload = previewPayload();
  _interaction = { interactive: true, hotkey: "F7" };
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
      anchorBoxFor: (element) => element.closest("li"),
      renderPreview,
    });
    window.damageCap.ready();
  };
  window.overlayTheme.bootstrapOverlayTheme(() => window.damageCap.getThemeVars(), "damageCap");

  el("btn-close").addEventListener("click", () => window.damageCap.close());
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (preview) layoutEditor?.cancel();
    else window.damageCap.close();
  });

  window.installOverlayDrag({
    isInteractive: () => !preview && !!_interaction.interactive,
    moveBy: (dx, dy) => window.damageCap.moveBy(dx, dy),
  });

  window.damageCap.onData((payload) => {
    _payload = payload && typeof payload === "object" ? payload : null;
    render();
  });
  window.damageCap.onInteraction((state) => {
    if (state && typeof state === "object") {
      _interaction = { interactive: !!state.interactive, hotkey: String(state.hotkey || "") };
    }
    renderInteraction();
  });
  window.damageCap.onThemeVars((vars) => {
    window.overlayTheme.applyThemeVars(vars);
    layoutEditor?.refresh();
  });
  window.damageCap.onMessages((messages) => finishBootstrap(window.overlayI18n.apply(messages)));
  window.overlayI18n.onApply(() => {
    render();
    renderInteraction();
  });
  void window.overlayI18n.load(() => window.damageCap.getMessages()).then(finishBootstrap);
});
