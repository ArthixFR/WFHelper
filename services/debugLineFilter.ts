// Prefilter real-time sources before IPC; eeLogMonitor remains authoritative.

// Lowercase to allow a single case-insensitive check without regex cost.
const FILTER_SUBSTRINGS_LOWER = [
  "loadingcompleteend", // relic selection screen ready (primary trigger)
  "populateinventorygrid", // relic selection screen ready (fallback trigger)
  "initmapping", // relic picker close (returns to gameplay)
  "dialog::sendresult", // relic/riven dialog closing
  "pause countdown done", // mission reward trigger
  "got rewards", // mission reward trigger
  "voidprojections: local player gets reward", // what the player's own relic gave
  "projectionrewardchoice.lua", // reward cards rendering (early-scan signal)
  "omegarerollselection.swf", // riven rolling screen opened
  "diorama setup", // riven diorama ready (OmegaRerollSelection.lua)
  "npcmanager::clearagents", // riven session close
  "recycled effects", // riven session close (alt signal)
  "dialog::createokcancel", // riven cycle confirm / choice confirm
  "themeddetailedpurchasedialog", // chat riven HudVis + PopulateInfo detection
  "tradingpost.lua", // trade partner detection
  "you are offering", // trade dialog buffering start
  "the trade was successful", // trade dialog success
  "chatredux::addtab", // incoming whisper opens a private chat tab
  "mainmenu::logindone", // inventory refresh after login
  "eom missionlocationunlocked=", // mission end: the post-mission inventory is in memory briefly
  "topmenu.lua: abort:", // mission abort
  "syncautopopulatedconsumables for mission", // mission type and node
  "onstatestarted, mission type=", // mission type
  "crewshipmgr - next mission rmi:", // railjack node, when the ship left from the dry dock
  // Loot rotation card: mission start, then each payout, as it happens.
  "themedsquadoverlay.lua: mission name:",
  "themedsquadoverlay.lua: pending mission:",
  "mapredux.lua: confirm sector",
  "set squad mission",
  "client loaded {",
  "client joining mission in-progress",
  "defensereward.swf",
  "rewardutilities: gave reward tier",
  "survival: gave reward tier",
  "wavedefend.lua: defense wave:",
  "disruption: state change",
  "disruption: total artifacts complete this round",
  "completed defense for artifact",
  "endless mission reward given",
  "playsimarisdialog(acceptdailytask)", // synthesis target card
  // Damage cap card: the six-line block the game writes per hit on a dead enemy.
  // Only these blocks use these lines, so the volume stays low.
  "game [info]: damaging dead avatar:",
  "game [info]: dd.healthdamage=",
  "game [info]: source: ",
  "game [info]: source obj type: ",
  " - dmg pct: ",
  // A damage number past the cap overflows; logged for living enemies too.
  "got negative amount damage in process text",
  "sys [error]: from source ",
  "sys [info]: to affected entity ",
  // Who owns each avatar, so a host can tell its own capped hits from the squad's.
  // A few thousand lines over a whole evening of play.
  "sys [info]: logged in ",
  " - new avatar: ",
  "setting owner player to ",
  "setting owner avatar to ",
  "got creator change. oldcreator:",
] as const;

// Match eeLogMonitor's picker cooldown because the game repeats these lines.
const RELIC_PICKER_SUPPRESS_MS = 7500;
// One AddTab forward per window is enough; also guards re-delivery regressions.
const CHAT_TAB_SUPPRESS_MS = 2000;
const CHAT_RIVEN_WEAPON_WINDOW_MS = 2000;
const REROLL_WEAPON_WINDOW_MS = 15_000;

export class DebugLineGate {
  private relicSuppressUntil = 0;
  private chatTabSuppressUntil = 0;
  private rivenWeaponLoadUntil = 0;

  /** True when the line should be forwarded to eeLogMonitor's handleLine. */
  wants(msg: string, now: number): boolean {
    const msgLower = msg.toLowerCase();
    const isWeaponResourceLoad =
      msgLower.includes("/lotus/weapons/") &&
      (msgLower.includes("resourceloader") ||
        msgLower.includes("resloader") ||
        msgLower.includes("resource load completed"));
    if (msgLower.includes("omegarerollselection.swf")) {
      this.rivenWeaponLoadUntil = now + REROLL_WEAPON_WINDOW_MS;
    } else if (msgLower.includes("themeddetailedpurchasedialog") && msgLower.includes("hudvis")) {
      this.rivenWeaponLoadUntil = now + CHAT_RIVEN_WEAPON_WINDOW_MS;
    }
    if (isWeaponResourceLoad && now >= this.rivenWeaponLoadUntil) return false;
    if (!isWeaponResourceLoad && !FILTER_SUBSTRINGS_LOWER.some((s) => msgLower.includes(s))) {
      return false;
    }

    const isRelicLine =
      msgLower.includes("loadingcompleteend") || msgLower.includes("populateinventorygrid");
    if (isRelicLine) {
      if (now < this.relicSuppressUntil) return false;
      this.relicSuppressUntil = now + RELIC_PICKER_SUPPRESS_MS;
    }

    if (msgLower.includes("chatredux::addtab")) {
      if (now < this.chatTabSuppressUntil) return false;
      this.chatTabSuppressUntil = now + CHAT_TAB_SUPPRESS_MS;
    }

    return true;
  }
}
