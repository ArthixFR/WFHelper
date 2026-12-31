/** Runs the squad link in a process of its own: it takes packets from the internet through
 *  native code, and neither may bring the app down. */
import { createSquadLinkNode, type LinkEvent, type SquadLinkNode } from "./squadLinkNode";
import type { TestFriendResult } from "../config/shared/squadShareTypes";
import type { SquadMessage } from "./squadProtocol";

export type LinkCommand =
  | { type: "start"; seed: string; friends: string[]; wanted: string[] }
  | { type: "friends"; keys: string[] }
  | { type: "wanted"; keys: string[] }
  | { type: "send"; key: string; message: SquadMessage }
  | { type: "test"; key: string; id: number }
  | { type: "stop" };

export type LinkReport =
  | LinkEvent
  | { type: "listening" }
  | { type: "tested"; id: number; result: TestFriendResult }
  | { type: "failed"; message: string };

const STOP_TIMEOUT_MS = 2_000;

/** Tests keep to a network of their own: WFHELPER_SQUAD_BOOTSTRAP=127.0.0.1:<port>. */
function testNetwork(): { bootstrap?: { host: string; port: number }[] } {
  const port = /^127\.0\.0\.1:(\d+)$/.exec(process.env.WFHELPER_SQUAD_BOOTSTRAP ?? "")?.[1];
  return port ? { bootstrap: [{ host: "127.0.0.1", port: Number(port) }] } : {};
}

function run(): void {
  const { parentPort } = process;
  if (!parentPort) return;
  const report = (message: LinkReport): void => parentPort.postMessage(message);
  const fail = (error: unknown): void => report({ type: "failed", message: String(error) });
  let node: SquadLinkNode | null = null;

  function handle(command: LinkCommand): void {
    if (command.type === "start") {
      node = createSquadLinkNode({
        seed: Buffer.from(command.seed, "hex"),
        onEvent: report,
        ...testNetwork(),
      });
      node.setFriends(command.friends);
      node.start().then(() => report({ type: "listening" }), fail);
      node.setWanted(command.wanted);
    } else if (command.type === "friends") node?.setFriends(command.keys);
    else if (command.type === "wanted") node?.setWanted(command.keys);
    else if (command.type === "send") node?.send(command.key, command.message);
    else if (command.type === "test") {
      const { id } = command;
      void node?.test(command.key).then((result) => report({ type: "tested", id, result }));
    } else {
      setTimeout(() => process.exit(0), STOP_TIMEOUT_MS);
      void Promise.resolve(node?.stop()).finally(() => process.exit(0));
    }
  }

  parentPort.on("message", (event) => {
    try {
      handle(event.data as LinkCommand);
    } catch (error) {
      fail(error);
    }
  });
}

run();
