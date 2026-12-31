const preview = window.overlayPreview;
if (preview) {
  window.arbiSummary = {
    getThemeVars: window.overlay.getThemeVars,
    getMessages: window.overlay.getMessages,
    onThemeVars: window.overlay.onThemeVars,
    onMessages: window.overlay.onMessages,
    ready: () => {},
    moveBy: () => {},
    onData: () => () => {},
    openDetails: () => {},
    close: () => {},
  };
}
let layoutEditor = null;
let _runId = null;
let _summary = null;

const t = window.overlayI18n.t;
function el(id) {
  return document.getElementById(id);
}

function field(name) {
  return document.querySelector(`[data-reward-field="${name}"]`);
}

function formatDuration(totalSeconds) {
  const duration = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(duration / 3600);
  const minutes = Math.floor((duration % 3600) / 60);
  const seconds = duration % 60;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  return `${minutes}m ${seconds}s`;
}

function missionLabel(data) {
  if (data.missionType === "defense") return t("arbi.type.defense");
  if (data.missionType === "interception") return t("arbi.type.interception");
  if (data.missionType === "disruption") return t("arbi.type.disruption");
  const raw = typeof data.missionTypeRaw === "string" ? data.missionTypeRaw : "";
  // Anything else is the game's own MT_ enum, which only exists in English.
  return raw
    ? raw
        .replace(/^MT_/, "")
        .toLowerCase()
        .replace(/(^|_)\w/g, (c) => c.replace("_", " ").toUpperCase())
    : t("overlay.arbi.missionFallback");
}

function renderSummary() {
  const data = _summary;
  if (!data) return;
  const live = data.live === true;

  // Figures from the app of the friend who hosts, not from this player's own log.
  const via = live && typeof data.via === "string" ? data.via : "";
  el("panel-label").textContent = via
    ? t("overlay.share.via", { name: via })
    : t(live ? "overlay.arbi.live" : "overlay.arbi.complete");
  // A run still going has no record to open yet, nor an end.
  el("btn-details").hidden = live;
  el("run-end").hidden = live;
  el("run-pace").hidden = !live;
  // The log records spawns, not kills: a run still going says so plainly.
  field("dronesLabel").textContent = t(
    live ? "overlay.arbi.droneSpawns" : "overlay.arbi.droneKills",
  );
  field("killsLabel").textContent = t(
    live ? "overlay.arbi.enemySpawns" : "overlay.arbi.totalKills",
  );
  field("killsPerDroneLabel").textContent = t(
    live ? "overlay.arbi.enemiesPerDrone" : "arbi.kpi.killsPerDrone",
  );
  // A live card is passive like the other in-game overlays; the hotkey unlocks it.
  const interaction = live && data.interaction ? data.interaction : null;
  document.documentElement.classList.toggle(
    "is-passive",
    !!interaction && !interaction.interactive,
  );
  field("dragHint").textContent =
    interaction && !interaction.interactive && interaction.hotkey
      ? t("overlay.hint.interact", { hotkey: interaction.hotkey })
      : t("overlay.hint.rightClickDrag");
  el("run-node").textContent = data.node || t("overlay.arbi.unknownNode");
  const tier = typeof data.tier === "string" && /^[SABCDF]$/.test(data.tier) ? data.tier : "";
  const tierEl = el("run-tier");
  tierEl.hidden = !tier;
  tierEl.dataset.tier = tier;
  tierEl.textContent = tier ? t("arbi.tier.label", { tier }) : "";
  el("run-type").textContent = missionLabel(data);
  el("run-duration").textContent = formatDuration(data.durationSec);
  el("run-rotations").textContent = t("overlay.arbi.rotations", {
    count: Number(data.rotations) || 0,
  });

  const locale = window.overlayI18n.getLocale();
  const unknown = live ? "—" : "?";
  const format = (value, decimals = 1) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return unknown;
    return value.toLocaleString(locale, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  };
  el("kpi-vitus").textContent = format(data.expectedVitusMean);
  el("kpi-uncertainty").textContent =
    typeof data.expectedVitusStd === "number" &&
    Number.isFinite(data.expectedVitusStd) &&
    data.expectedVitusStd > 0
      ? ` ±${format(data.expectedVitusStd)}`
      : "";
  for (const [id, value, decimals] of [
    ["kpi-kpm", data.recentKpm, 0],
    ["kpi-actual", data.vitusActual, 0],
    ["kpi-drones", data.drones, 0],
    ["kpi-kills", data.totalEnemies, 0],
    ["kpi-vitus-rate", data.expectedVitusPerMin, 2],
    ["kpi-kill-rate", data.killsPerMin, 1],
    ["kpi-kills-per-drone", data.killsPerDrone, 1],
  ])
    el(id).textContent = format(value, decimals);
  const saturation = format(data.pctTimeAt15Plus);
  el("kpi-saturation").textContent = saturation === unknown ? saturation : `${saturation}%`;
  const interval = format(data.avgDroneIntervalSec);
  el("kpi-drone-interval").textContent = interval === unknown ? interval : `${interval}s`;
  const players = Array.isArray(data.players)
    ? data.players.filter((name) => typeof name === "string" && name.trim())
    : [];
  const squadSize =
    Number.isInteger(data.squadSize) && data.squadSize > 0 && data.squadSize <= 4
      ? ` (${data.squadSize})`
      : "";
  el("run-squad").textContent =
    `${t("relics.squadLabel")}${squadSize}: ${players.length ? players.join(", ") : t("common.unknown")}`;
  el("run-end").textContent = live
    ? ""
    : data.endReason === "aborted"
      ? t("arbi.end.aborted")
      : t("arbi.end.mission-end");
}

function onSummaryData(data) {
  if (!data || typeof data !== "object") return;
  _runId = typeof data.id === "string" && data.id ? data.id : null;
  _summary = data;
  renderSummary();
}

function renderSummaryPreview(state) {
  const unknown = state.previewVariant === "unknown";
  const long = state.previewVariant === "long";
  onSummaryData({
    live: state.previewVariant === "live",
    recentKpm: 412,
    id: "preview",
    node: long ? "Outer Terminus (Pluto)" : "Casta (Ceres)",
    tier: unknown ? null : long ? "F" : "A",
    missionType: long ? "interception" : "defense",
    durationSec: 1842,
    rotations: 6,
    expectedVitusMean: 48.5,
    expectedVitusStd: unknown ? null : 6.2,
    drones: 184,
    totalEnemies: 4238,
    pctTimeAt15Plus: 74.2,
    vitusActual: unknown ? null : 51,
    expectedVitusPerMin: unknown ? null : 1.58,
    killsPerMin: unknown ? null : 138,
    killsPerDrone: unknown ? null : 23,
    avgDroneIntervalSec: unknown ? null : 9.8,
    players: unknown
      ? []
      : long
        ? ["TennoWithALongerName", "SecondSquadMember", "ThirdTenno", "FourthTenno"]
        : ["Tenno", "Volt", "Wisp", "Nova"],
    squadSize: unknown ? null : 4,
    endReason: long ? "aborted" : "mission-end",
  });
}

document.addEventListener("DOMContentLoaded", () => {
  let bootstrapped = false;
  const finishBootstrap = (loaded) => {
    if (!loaded || bootstrapped) return;
    bootstrapped = true;
    layoutEditor = window.installOverlayLayout({
      ...(preview ? { defaultFieldStyle: preview.config.defaultFieldStyle } : {}),
      anchorBoxFor: (element) => element.closest(".kpi"),
      renderPreview: renderSummaryPreview,
    });
    window.arbiSummary.ready();
  };
  window.overlayTheme.bootstrapOverlayTheme(() => window.arbiSummary.getThemeVars(), "arbiSummary");

  el("btn-close").addEventListener("click", () => {
    if (!preview) window.arbiSummary.close();
  });
  el("btn-details").addEventListener("click", () => {
    if (!preview && _runId) window.arbiSummary.openDetails(_runId);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (preview) layoutEditor?.cancel();
      else window.arbiSummary.close();
    }
  });

  window.installOverlayDrag({
    isInteractive: () => !preview,
    moveBy: (dx, dy) => window.arbiSummary.moveBy(dx, dy),
  });

  window.arbiSummary.onData(onSummaryData);
  window.arbiSummary.onThemeVars((vars) => {
    window.overlayTheme.applyThemeVars(vars);
    layoutEditor?.refresh();
  });
  window.arbiSummary.onMessages((messages) => finishBootstrap(window.overlayI18n.apply(messages)));
  // Header and KPI values are rebuilt from the stored run on a language change.
  window.overlayI18n.onApply(renderSummary);
  void window.overlayI18n.load(() => window.arbiSummary.getMessages()).then(finishBootstrap);
});
