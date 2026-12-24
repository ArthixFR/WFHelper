import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  forceEeLogPoll,
  startWatching,
  stopWatching,
  type ParsedLogTrade,
} from "../../services/eeLogMonitor";

const hoisted = vi.hoisted(() => ({ logPath: "" }));

vi.mock("chokidar", () => ({
  default: { watch: () => ({ on: () => undefined, close: () => undefined }) },
}));

vi.mock("../../services/eeLogPath", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/eeLogPath")>()),
  resolveEeLogPath: () => hoisted.logPath,
}));

vi.mock("../../services/dbwinMonitor", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../services/dbwinMonitor")>()),
  isDbwinActive: () => false,
  startDbwinWorker: () => undefined,
  stopDbwinWorker: () => undefined,
}));

const TAIL = ", title= leftItem=/Menu/Confirm_Item_Ok, rightItem=/Menu/Confirm_Item_Cancel)\r\n";

function dialog(confirm: string, item: string, receiving: string): string {
  return (
    `904.180 Script [Info]: Dialog.lua: Dialog::CreateOkCancel(description=${confirm} \r\n` +
    `\r${item}\r\r\n\r\r\n${receiving} \r\n\rPlatinum x 240${TAIL}` +
    "907.515 Script [Info]: Dialog.lua: Dialog::SendResult(4)\r\n"
  );
}

function notice(text: string): string {
  return `908.365 Script [Info]: Dialog.lua: Dialog::CreateOk(description=${text}, title= leftItem=/Menu/Confirm_Item_Ok)\r\n`;
}

const FRENCH = dialog(
  "Souhaitez-vous vraiment accepter cet échange? Vous proposez:",
  "Arcane Tonnerre de Feu \uE082\uE082",
  "et vous recevrez de BuyerName\uE000 ceci:",
);
const ENGLISH = dialog(
  "Are you sure you want to accept this trade? You are offering:",
  "Arcane Hot Shot \uE082\uE082",
  "and will receive from BuyerName\uE000 the following:",
);

describe("EE.log trades by client language", () => {
  let tmpDir = "";
  let trades: ParsedLogTrade[] = [];

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "wfh-trade-locale-"));
    hoisted.logPath = path.join(tmpDir, "EE.log");
    fs.writeFileSync(hoisted.logPath, "");
    trades = [];
    startWatching({ onTradeConfirmed: (trade: ParsedLogTrade) => trades.push(trade) });
  });

  afterEach(() => {
    stopWatching();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it.each([
    ["fr", FRENCH, "L'échange a réussi!", "Arcane Tonnerre de Feu (RANK 2)"],
    ["en", ENGLISH, "The trade was successful!", "Arcane Hot Shot (RANK 2)"],
  ])("confirms a %s trade once it succeeded", (locale, opened, success, item) => {
    fs.appendFileSync(hoisted.logPath, opened);
    forceEeLogPoll();
    expect(trades).toEqual([]);

    fs.appendFileSync(hoisted.logPath, notice(success));
    forceEeLogPoll();
    expect(trades).toHaveLength(1);
    expect(trades[0]).toMatchObject({
      locale,
      type: "sale",
      platChange: 240,
      partner: "BuyerName",
      items: [{ displayName: item, count: 1, direction: "given" }],
    });
  });

  it("records nothing when a French trade does not succeed", () => {
    fs.appendFileSync(hoisted.logPath, FRENCH + notice("L'échange a échoué!"));
    forceEeLogPoll();
    expect(trades).toEqual([]);
  });
});
