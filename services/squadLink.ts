// The app's side of the squad link: starts its process, talks to it, and starts it again
// if it dies.

import path from "node:path";

import type { TestFriendResult } from "../config/shared/squadShareTypes";
import { withScope } from "./logger";
import type { LinkEvent } from "./squadLinkNode";
import type { LinkCommand, LinkReport } from "./squadLinkWorker";
import type { SquadMessage } from "./squadProtocol";

const log = withScope("squadLink");

const RESTART_MS = 10_000;
const MAX_RESTART_MS = 5 * 60_000;

interface LinkProcess {
  postMessage(message: unknown): void;
  kill(): boolean;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
}

interface SquadLinkDeps {
  onEvent: (event: LinkEvent) => void;
  spawn?: (modulePath: string) => LinkProcess;
}

function spawnUtilityProcess(modulePath: string): LinkProcess {
  const { utilityProcess } = require("electron") as typeof import("electron");
  return utilityProcess.fork(modulePath, [], {
    serviceName: "WFHelper Squad Link",
    stdio: "ignore",
  }) as unknown as LinkProcess;
}

export function createSquadLink({ onEvent, spawn = spawnUtilityProcess }: SquadLinkDeps) {
  let child: LinkProcess | null = null;
  let seed: string | null = null;
  let friends: string[] = [];
  let wanted: string[] = [];
  let restartTimer: ReturnType<typeof setTimeout> | null = null;
  /** Ends in a row, without the link coming up in between. */
  let failures = 0;
  let nextTest = 0;
  const tests = new Map<number, (result: TestFriendResult) => void>();

  function tell(command: LinkCommand): void {
    child?.postMessage(command);
  }

  function onReport(report: LinkReport): void {
    if (report.type === "tested") {
      tests.get(report.id)?.(report.result);
      tests.delete(report.id);
    } else if (report.type === "listening") {
      failures = 0;
      log.info("[SquadLink] ready for friends");
    } else if (report.type === "failed") log.warn("[SquadLink]", report.message);
    else onEvent(report);
  }

  function launch(): void {
    if (seed === null || child) return;
    const started = spawn(path.join(__dirname, "squadLinkWorker.js"));
    child = started;
    started.on("message", (report) => {
      if (child === started) onReport(report as LinkReport);
    });
    started.on("exit", (code) => {
      if (child !== started) return;
      child = null;
      log.warn(`[SquadLink] process ended (code ${String(code)})`);
      failTests();
      for (const key of friends) onEvent({ type: "status", key, status: "offline" });
      restartTimer = setTimeout(launch, Math.min(MAX_RESTART_MS, RESTART_MS * 2 ** failures++));
      restartTimer.unref?.();
    });
    tell({ type: "start", seed, friends, wanted });
  }

  function failTests(): void {
    for (const settle of tests.values()) settle("unreachable");
    tests.clear();
  }

  return {
    start(nextSeed: string, keys: string[]): void {
      seed = nextSeed;
      friends = keys;
      launch();
    },
    setFriends(keys: string[]): void {
      friends = keys;
      tell({ type: "friends", keys });
    },
    setWanted(keys: string[]): void {
      wanted = keys;
      tell({ type: "wanted", keys });
    },
    send(key: string, message: SquadMessage): void {
      tell({ type: "send", key, message });
    },
    test(key: string): Promise<TestFriendResult> {
      if (!child) return Promise.resolve("unreachable");
      return new Promise((resolve) => {
        const id = nextTest++;
        tests.set(id, resolve);
        tell({ type: "test", key, id });
      });
    },
    /** The process says goodbye to the network, then ends by itself. */
    stop(): void {
      if (restartTimer) clearTimeout(restartTimer);
      restartTimer = null;
      tell({ type: "stop" });
      child = null;
      seed = null;
      failTests();
    },
  };
}

export type SquadLink = ReturnType<typeof createSquadLink>;
