const preview = window.overlayPreview;
if (preview) {
  // The overlay editor loads this page in a frame; it gets sample data, never IPC.
  window.lootRotation = {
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
let _payload = null;
let _interaction = { interactive: !!preview, hotkey: "" };
let layoutEditor = null;

function el(id) {
  return document.getElementById(id);
}

// Literal keys only: the i18n check looks for each one in the overlay sources.
const KIND_KEYS = {
  survival: "overlay.loot.type.survival",
  defense: "arbi.type.defense",
  excavation: "overlay.loot.type.excavation",
  interception: "arbi.type.interception",
  disruption: "arbi.type.disruption",
};
const MILESTONE_KEYS = {
  minute: "overlay.loot.atMinute",
  wave: "overlay.loot.atWave",
  round: "overlay.loot.atRound",
  excavator: "overlay.loot.atExcavator",
};
const RARITY_CLASSES = {
  common: "rarity-common",
  uncommon: "rarity-uncommon",
  rare: "rarity-rare",
  legendary: "rarity-legendary",
};

function formatChance(chance) {
  if (typeof chance !== "number" || !Number.isFinite(chance)) return "";
  const locale = window.overlayI18n.getLocale();
  const digits = chance >= 10 ? 1 : 2;
  return `${chance.toLocaleString(locale, { maximumFractionDigits: digits })}%`;
}

function formatPrice(price) {
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) return "";
  const locale = window.overlayI18n.getLocale();
  return `${price.toLocaleString(locale, { maximumFractionDigits: 0 })} p`;
}

function rewardList(rewards) {
  const list = document.createElement("ul");
  list.className = "rewards";
  for (const reward of rewards) {
    const row = document.createElement("li");
    row.className = RARITY_CLASSES[String(reward.rarity || "").toLowerCase()] || "rarity-common";
    const name = document.createElement("span");
    name.className = "reward-name";
    name.dataset.rewardField = "itemName";
    name.textContent = reward.itemDisplay || reward.item;
    const price = document.createElement("span");
    price.className = "reward-price";
    price.dataset.rewardField = "platinumValue";
    price.textContent = formatPrice(reward.price);
    if (price.textContent) price.title = t("common.platinum");
    const chance = document.createElement("span");
    chance.className = "reward-chance";
    chance.dataset.rewardField = "chance";
    chance.textContent = formatChance(reward.chance);
    row.append(name, price, chance);
    list.append(row);
  }
  return list;
}

function renderSections(sections) {
  const host = el("sections");
  host.replaceChildren();
  // A lone section needs no heading: the lines above already name it.
  const titled = sections.length > 1;
  for (const section of sections) {
    const rewards = Array.isArray(section.rewards) ? section.rewards : [];
    if (titled) {
      const title = document.createElement("div");
      title.className = "section-title";
      title.dataset.rewardField = "sectionTitle";
      title.textContent = section.rotation
        ? t("wiki.place.rotation", { rotation: section.rotation })
        : t("overlay.loot.missionReward");
      host.append(title);
    }
    host.append(rewardList(rewards));
  }
}

/** "1-2 → A · 3-4 → B": conduits defended next round, grouped by the rotation they pay. */
function conduitMapping(byConduits) {
  const groups = [];
  byConduits.forEach((rotation, index) => {
    const last = groups[groups.length - 1];
    if (last && last.rotation === rotation) last.to = index + 1;
    else groups.push({ rotation, from: index + 1, to: index + 1 });
  });
  return groups
    .map((g) => `${g.from === g.to ? g.from : `${g.from}-${g.to}`} \u2192 ${g.rotation}`)
    .join(" \u00b7 ");
}

function missionList(missions) {
  const list = document.createElement("ul");
  list.className = "rewards missions";
  for (const mission of missions) {
    const row = document.createElement("li");
    const name = document.createElement("span");
    name.className = "reward-name";
    name.dataset.rewardField = "itemName";
    name.textContent = `${mission.node} (${mission.planet})`;
    const type = document.createElement("span");
    type.className = "mission-type";
    type.textContent = mission.mission;
    const level = document.createElement("span");
    level.className = "reward-chance";
    level.textContent = `${mission.minLevel}-${mission.maxLevel}`;
    row.append(type, name, level);
    list.append(row);
  }
  return list;
}

function renderSynthesis(target) {
  el("panel-label").textContent = t("syndicates.synthesisTarget");
  el("shared").hidden = true;
  el("node").textContent = target.name;
  el("meta").textContent = t("overlay.synthesis.scans", { count: target.scansRequired });
  for (const id of ["rotation-done", "round-map", "next-rotation", "next-milestone"]) {
    el(id).textContent = "";
  }
  el("sections").replaceChildren(missionList(target.missions));
  el("empty").textContent = t("overlay.synthesis.noMission");
  el("empty").hidden = target.missions.length > 0;
}

function render() {
  const data = _payload;
  if (!data) return;
  if (data.phase === "synthesis") {
    renderSynthesis(data.target);
    return;
  }
  el("panel-label").textContent = t("overlay.loot.title");
  // Told by the app of the friend who hosts, not by this player's own log.
  el("shared").hidden = !data.shared;
  el("empty").textContent = t("overlay.loot.noTable");
  el("node").textContent = data.node || t("overlay.arbi.unknownNode");
  const kindKey = KIND_KEYS[data.kind];
  const meta = [kindKey ? t(kindKey) : data.modeLabel || ""];
  if (data.arbitration) meta.push(t("overlay.arbi.missionFallback"));
  el("meta").textContent = meta.filter(Boolean).join(" \u00b7 ");

  const sections = Array.isArray(data.sections) ? data.sections : [];
  const single = sections.length === 1 && sections[0].rotation === null;
  const done = [];
  if (data.finished) done.push(t("overlay.loot.rotationDone", { rotation: data.finished }));
  else if (data.phase === "rotation" && data.kind === "disruption") {
    // As a client the log hides the conduits, so the rotation paid is unknown.
    done.push(t("overlay.loot.roundDone", { round: data.completed }));
  }
  if (typeof data.conduits === "number") {
    done.push(t("overlay.loot.conduits", { count: data.conduits }));
  }
  if (single) done.push(t("overlay.loot.missionReward"));
  el("rotation-done").textContent = done.join(" \u00b7 ");

  const byConduits = Array.isArray(data.nextByConduits) ? data.nextByConduits : null;
  const round = data.phase === "start" ? 1 : data.nextMilestone?.value;
  el("round-map").textContent =
    byConduits && round
      ? t("overlay.loot.roundByConduits", { round, mapping: conduitMapping(byConduits) })
      : "";

  el("next-rotation").textContent =
    data.next && !byConduits ? t("overlay.loot.nextRotation", { rotation: data.next }) : "";
  const milestone = data.nextMilestone;
  const milestoneKey = milestone && !byConduits ? MILESTONE_KEYS[milestone.unit] : null;
  el("next-milestone").textContent = milestoneKey
    ? t(milestoneKey, { value: milestone.value })
    : "";

  renderSections(sections);
  el("empty").hidden = sections.some((s) => Array.isArray(s.rewards) && s.rewards.length > 0);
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

const PREVIEW_REWARDS = [
  { item: "Axi A2 Relic", rarity: "Uncommon", chance: 25.81, price: 8 },
  { item: "Axi V8 Relic", rarity: "Uncommon", chance: 12.5, price: null },
  { item: "2,000 Endo", rarity: "Common", chance: 9.68, price: null },
  { item: "Arcane Energize", rarity: "Legendary", chance: 0.85, price: 145 },
  { item: "Vital Sense", rarity: "Rare", chance: 2.26, price: 12 },
];

const PREVIEW_TARGET = {
  name: "Boiler",
  scansRequired: 4,
  missions: [
    { node: "Isos", planet: "Eris", mission: "Capture", minLevel: 32, maxLevel: 36 },
    { node: "Horend", planet: "Deimos", mission: "Capture", minLevel: 12, maxLevel: 14 },
    { node: "Cholistan", planet: "Europa", mission: "Excavation", minLevel: 23, maxLevel: 33 },
  ],
};

function previewPayload(variant) {
  if (variant === "synthesis") return { phase: "synthesis", target: PREVIEW_TARGET };
  const base = {
    node: "Ur (Uranus)",
    arbitration: false,
    modeLabel: null,
    conduits: null,
    nextByConduits: null,
    nextMilestone: null,
  };
  if (variant === "start") {
    return {
      ...base,
      phase: "start",
      node: "Hydron (Sedna)",
      kind: "defense",
      finished: null,
      next: "A",
      sections: [{ rotation: "A", rewards: PREVIEW_REWARDS.slice(0, 4) }],
    };
  }
  if (variant === "disruption") {
    return {
      ...base,
      phase: "rotation",
      kind: "disruption",
      completed: 2,
      finished: "B",
      next: "C",
      conduits: 3,
      nextByConduits: ["A", "B", "B", "C"],
      nextMilestone: { unit: "round", value: 3 },
      shared: true,
      sections: [
        { rotation: "A", rewards: PREVIEW_REWARDS.slice(0, 2) },
        { rotation: "B", rewards: PREVIEW_REWARDS.slice(2, 4) },
        { rotation: "C", rewards: PREVIEW_REWARDS.slice(4) },
      ],
    };
  }
  return {
    ...base,
    phase: "rotation",
    node: "Mot (Void)",
    kind: "survival",
    completed: 2,
    finished: "A",
    next: "B",
    nextMilestone: { unit: "minute", value: 15 },
    sections: [{ rotation: "B", rewards: PREVIEW_REWARDS }],
  };
}

function renderPreview(state) {
  _payload = previewPayload(state.previewVariant);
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
    window.lootRotation.ready();
  };
  window.overlayTheme.bootstrapOverlayTheme(
    () => window.lootRotation.getThemeVars(),
    "lootRotation",
  );

  el("btn-close").addEventListener("click", () => window.lootRotation.close());
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (preview) layoutEditor?.cancel();
    else window.lootRotation.close();
  });

  window.installOverlayDrag({
    isInteractive: () => !preview && !!_interaction.interactive,
    moveBy: (dx, dy) => window.lootRotation.moveBy(dx, dy),
  });

  window.lootRotation.onData((payload) => {
    _payload = payload && typeof payload === "object" ? payload : null;
    render();
  });
  window.lootRotation.onInteraction((state) => {
    if (state && typeof state === "object") {
      _interaction = { interactive: !!state.interactive, hotkey: String(state.hotkey || "") };
    }
    renderInteraction();
  });
  window.lootRotation.onThemeVars((vars) => {
    window.overlayTheme.applyThemeVars(vars);
    layoutEditor?.refresh();
  });
  window.lootRotation.onMessages((messages) => finishBootstrap(window.overlayI18n.apply(messages)));
  window.overlayI18n.onApply(() => {
    render();
    renderInteraction();
  });
  void window.overlayI18n.load(() => window.lootRotation.getMessages()).then(finishBootstrap);
});
