import ctx from "./context";
import { addInventoryListener } from "./inventoryIpc";
import { sendDesktopNotificationRaw } from "./worldStateIpc";
import {
  checkAdversaryVendorsSoon,
  initAdversaryVendorAlerts,
  stopAdversaryVendorAlerts,
} from "../services/adversaryVendorAlerts";
import * as itemDb from "../services/itemDatabase";
import { dispatch, getChannelState } from "../services/notificationChannels";
import { isWarframeRunningCached } from "../services/warframeStatus";
import { asRecord } from "../config/shared/objectValidation";

let _removeInventoryListener: (() => void) | null = null;

/** An alert goes out once per rotation, so it waits until a channel can carry it. */
function alertsDeliverable(): boolean {
  const state = getChannelState();
  const routes = state.sources.adversaryVendors;
  const nativeHeld = state.nativeOnlyWhileGameRunning && isWarframeRunningCached() === false;
  if (routes.native && !nativeHeld) return true;
  return routes.webhook && Object.values(state.webhooks).some((webhook) => webhook.configured);
}

export function register(): void {
  initAdversaryVendorAlerts({
    settings: () => ctx.overlaySettings.adversaryAlerts,
    inventory: () => asRecord(ctx.currentInventoryData),
    itemName: (itemType) => itemDb.lookupItem(itemType)?.name,
    deliverable: alertsDeliverable,
    notify: (title, body) =>
      dispatch({ source: "adversaryVendors", title, body }, () =>
        sendDesktopNotificationRaw(title, body, "world"),
      ),
  });
  _removeInventoryListener ??= addInventoryListener(checkAdversaryVendorsSoon);
}

export function shutdown(): void {
  _removeInventoryListener?.();
  _removeInventoryListener = null;
  stopAdversaryVendorAlerts();
}
