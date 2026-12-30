import { installOverlayLayoutBridge } from "./ipc/overlayLayoutPreload";
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { onIpc } from "./ipc/preloadListeners";
import { installOverlayContentVisibility } from "./ipc/overlayContentVisibility";
import {
  ARBI_SUMMARY_CLOSE,
  ARBI_SUMMARY_DATA,
  ARBI_SUMMARY_OPEN_DETAILS,
  ARBI_SUMMARY_READY,
  DAMAGE_CAP_CLOSE,
  DAMAGE_CAP_DATA,
  DAMAGE_CAP_INTERACTION,
  DAMAGE_CAP_READY,
  KILL_PACE_CLOSE,
  KILL_PACE_DATA,
  KILL_PACE_INTERACTION,
  KILL_PACE_READY,
  LOOT_ROTATION_CLOSE,
  LOOT_ROTATION_DATA,
  LOOT_ROTATION_INTERACTION,
  LOOT_ROTATION_READY,
  OVERLAY_DRAG_MOVE,
  OVERLAY_GET_MESSAGES,
  OVERLAY_GET_THEME_VARS,
  OVERLAY_MESSAGES,
  OVERLAY_THEME_VARS,
} from "./config/shared/ipcChannels";

const onArbiIpc = (
  channel: string,
  listener: (event: IpcRendererEvent, ...args: unknown[]) => void,
): (() => void) => onIpc(ipcRenderer, channel, listener);

installOverlayContentVisibility(ipcRenderer);
installOverlayLayoutBridge();

contextBridge.exposeInMainWorld("arbiSummary", {
  ready: () => ipcRenderer.send(ARBI_SUMMARY_READY),
  close: () => ipcRenderer.send(ARBI_SUMMARY_CLOSE),
  openDetails: (runId: string) => ipcRenderer.send(ARBI_SUMMARY_OPEN_DETAILS, runId),
  moveBy: (dx: number, dy: number) => ipcRenderer.send(OVERLAY_DRAG_MOVE, { dx, dy }),
  getThemeVars: () => ipcRenderer.invoke(OVERLAY_GET_THEME_VARS),
  getMessages: () => ipcRenderer.invoke(OVERLAY_GET_MESSAGES),
  onData: (cb: (payload: unknown) => void) =>
    onArbiIpc(ARBI_SUMMARY_DATA, (_event: unknown, payload: unknown) => cb(payload)),
  onThemeVars: (cb: (vars: unknown) => void) =>
    onArbiIpc(OVERLAY_THEME_VARS, (_event: unknown, vars: unknown) => cb(vars)),
  onMessages: (cb: (messages: unknown) => void) =>
    onArbiIpc(OVERLAY_MESSAGES, (_event: unknown, messages: unknown) => cb(messages)),
});

// The endless-mission loot overlay shares this preload; main checks every sender.
contextBridge.exposeInMainWorld("lootRotation", {
  ready: () => ipcRenderer.send(LOOT_ROTATION_READY),
  close: () => ipcRenderer.send(LOOT_ROTATION_CLOSE),
  moveBy: (dx: number, dy: number) => ipcRenderer.send(OVERLAY_DRAG_MOVE, { dx, dy }),
  getThemeVars: () => ipcRenderer.invoke(OVERLAY_GET_THEME_VARS),
  getMessages: () => ipcRenderer.invoke(OVERLAY_GET_MESSAGES),
  onData: (cb: (payload: unknown) => void) =>
    onArbiIpc(LOOT_ROTATION_DATA, (_event: unknown, payload: unknown) => cb(payload)),
  onInteraction: (cb: (state: unknown) => void) =>
    onArbiIpc(LOOT_ROTATION_INTERACTION, (_event: unknown, state: unknown) => cb(state)),
  onThemeVars: (cb: (vars: unknown) => void) =>
    onArbiIpc(OVERLAY_THEME_VARS, (_event: unknown, vars: unknown) => cb(vars)),
  onMessages: (cb: (messages: unknown) => void) =>
    onArbiIpc(OVERLAY_MESSAGES, (_event: unknown, messages: unknown) => cb(messages)),
});

// The damage cap card shares this preload too; main checks every sender.
contextBridge.exposeInMainWorld("damageCap", {
  ready: () => ipcRenderer.send(DAMAGE_CAP_READY),
  close: () => ipcRenderer.send(DAMAGE_CAP_CLOSE),
  moveBy: (dx: number, dy: number) => ipcRenderer.send(OVERLAY_DRAG_MOVE, { dx, dy }),
  getThemeVars: () => ipcRenderer.invoke(OVERLAY_GET_THEME_VARS),
  getMessages: () => ipcRenderer.invoke(OVERLAY_GET_MESSAGES),
  onData: (cb: (payload: unknown) => void) =>
    onArbiIpc(DAMAGE_CAP_DATA, (_event: unknown, payload: unknown) => cb(payload)),
  onInteraction: (cb: (state: unknown) => void) =>
    onArbiIpc(DAMAGE_CAP_INTERACTION, (_event: unknown, state: unknown) => cb(state)),
  onThemeVars: (cb: (vars: unknown) => void) =>
    onArbiIpc(OVERLAY_THEME_VARS, (_event: unknown, vars: unknown) => cb(vars)),
  onMessages: (cb: (messages: unknown) => void) =>
    onArbiIpc(OVERLAY_MESSAGES, (_event: unknown, messages: unknown) => cb(messages)),
});

// So does the live KPM card.
contextBridge.exposeInMainWorld("killPace", {
  ready: () => ipcRenderer.send(KILL_PACE_READY),
  close: () => ipcRenderer.send(KILL_PACE_CLOSE),
  moveBy: (dx: number, dy: number) => ipcRenderer.send(OVERLAY_DRAG_MOVE, { dx, dy }),
  getThemeVars: () => ipcRenderer.invoke(OVERLAY_GET_THEME_VARS),
  getMessages: () => ipcRenderer.invoke(OVERLAY_GET_MESSAGES),
  onData: (cb: (payload: unknown) => void) =>
    onArbiIpc(KILL_PACE_DATA, (_event: unknown, payload: unknown) => cb(payload)),
  onInteraction: (cb: (state: unknown) => void) =>
    onArbiIpc(KILL_PACE_INTERACTION, (_event: unknown, state: unknown) => cb(state)),
  onThemeVars: (cb: (vars: unknown) => void) =>
    onArbiIpc(OVERLAY_THEME_VARS, (_event: unknown, vars: unknown) => cb(vars)),
  onMessages: (cb: (messages: unknown) => void) =>
    onArbiIpc(OVERLAY_MESSAGES, (_event: unknown, messages: unknown) => cb(messages)),
});
