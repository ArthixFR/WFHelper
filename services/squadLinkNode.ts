// Direct, encrypted links to friends' apps. HyperDHT, a public network, finds a friend by
// public key and helps both routers open a way through; the data then goes PC to PC. Only
// friends get past the handshake, and one who sends junk or a flood is cut off.

import DHT from "hyperdht";

import type { FriendLinkStatus, TestFriendResult } from "../config/shared/squadShareTypes";
import {
  decodeMessage,
  encodeMessage,
  MAX_MESSAGE_BYTES,
  PROTOCOL_VERSION,
  type SquadMessage,
} from "./squadProtocol";

type LinkOutcome = Exclude<FriendLinkStatus, "idle" | "connecting">;

export type LinkEvent =
  | { type: "status"; key: string; status: Exclude<FriendLinkStatus, "idle"> }
  | { type: "message"; key: string; message: SquadMessage };

interface SquadLinkOptions {
  seed: Buffer;
  onEvent: (event: LinkEvent) => void;
  /** Tests run on a network of their own. */
  bootstrap?: DHT.Address[];
  retryMs?: readonly number[];
  helloTimeoutMs?: number;
}

interface Link {
  key: string;
  socket: DHT.SecretStream;
  /** This side dialed. */
  initiator: boolean;
  ready: boolean;
  /** Why this side cut it off, reported once it closes. */
  outcome: LinkOutcome | null;
  /** The other side does not keep up: figures are dropped rather than piled up. */
  congested: boolean;
  tokens: number;
  refilledAt: number;
}

const HELLO_TIMEOUT_MS = 10_000;
/** HyperDHT keeps a live link busy every 5 s, so this much silence means it is gone. */
const SILENCE_TIMEOUT_MS = 30_000;
const TEST_TIMEOUT_MS = 25_000;
const RETRY_MS = [3_000, 5_000, 10_000, 30_000, 60_000] as const;
/** Before a friend this side cut off is dialed again. */
const CUT_OFF_MS = 60_000;
/** Links one friend may have open at once: two that cross, and one that replaces a dead one. */
const MAX_LINKS_PER_FRIEND = 3;
/** A burst of messages, then so many a second; a busy mission sends about five. */
const BURST_MESSAGES = 60;
const MESSAGES_PER_SEC = 20;

function outcomeOf(code: string | undefined): LinkOutcome {
  return code === "PEER_NOT_FOUND" ? "offline" : "unreachable";
}

export function createSquadLinkNode(options: SquadLinkOptions) {
  const { onEvent } = options;
  const retryMs = options.retryMs ?? RETRY_MS;
  const helloTimeoutMs = options.helloTimeoutMs ?? HELLO_TIMEOUT_MS;
  const keyPair = DHT.keyPair(options.seed);
  const self = keyPair.publicKey.toString("hex");
  const links = new Set<Link>();
  const retries = new Map<string, { attempt: number; timer: NodeJS.Timeout | null }>();
  const tests = new Map<string, Set<(result: TestFriendResult) => void>>();
  let friends = new Set<string>();
  let wanted = new Set<string>();
  let stopped = false;

  // A node of the public network answers strangers' lookups; this one only asks.
  const dht = new DHT({
    ephemeral: true,
    ...(options.bootstrap ? { bootstrap: options.bootstrap, host: "127.0.0.1" } : {}),
  });
  const server = dht.createServer(
    { firewall: (remote) => stopped || !friends.has(remote.toString("hex")) },
    (socket) => attach(socket, socket.remotePublicKey.toString("hex"), false),
  );

  function linksOf(key: string): Link[] {
    return [...links].filter((link) => link.key === key);
  }

  function readyLink(key: string): Link | null {
    return linksOf(key).find((link) => link.ready) ?? null;
  }

  function settleTests(key: string, result: TestFriendResult): void {
    const waiting = tests.get(key);
    tests.delete(key);
    for (const settle of waiting ?? []) settle(result);
  }

  function clearRetry(key: string): void {
    const retry = retries.get(key);
    if (retry?.timer) clearTimeout(retry.timer);
    retries.delete(key);
  }

  function scheduleRetry(key: string, delayMs?: number): void {
    const attempt = retries.get(key)?.attempt ?? 0;
    clearRetry(key);
    if (stopped || !wanted.has(key)) return;
    const delay = delayMs ?? retryMs[Math.min(attempt, retryMs.length - 1)];
    const timer = setTimeout(() => {
      retries.set(key, { attempt: attempt + 1, timer: null });
      if (linksOf(key).length === 0) dial(key);
    }, delay);
    retries.set(key, { attempt, timer });
  }

  function dial(key: string): void {
    if (stopped || !friends.has(key)) return;
    onEvent({ type: "status", key, status: "connecting" });
    attach(dht.connect(Buffer.from(key, "hex"), { keyPair }), key, true);
  }

  function attach(socket: DHT.SecretStream, key: string, initiator: boolean): void {
    let failure: string | undefined;
    // Without a listener an error on the stream would end the process.
    socket.on("error", (error) => {
      failure = error.code;
    });
    if (stopped || !friends.has(key) || linksOf(key).length >= MAX_LINKS_PER_FRIEND) {
      socket.destroy();
      return;
    }
    const link: Link = {
      key,
      socket,
      initiator,
      ready: false,
      outcome: null,
      congested: false,
      tokens: BURST_MESSAGES,
      refilledAt: Date.now(),
    };
    links.add(link);
    let helloTimer: NodeJS.Timeout | null = null;
    const greet = (): void => {
      socket.setTimeout(SILENCE_TIMEOUT_MS);
      socket.write(encodeMessage({ type: "hello", version: PROTOCOL_VERSION }));
      helloTimer = setTimeout(() => {
        if (!link.ready) socket.destroy();
      }, helloTimeoutMs);
    };
    // The server only hands over sockets that are open already.
    if (initiator) socket.on("open", greet);
    else greet();
    socket.on("data", (data) => onData(link, data));
    socket.on("drain", () => {
      link.congested = false;
    });
    socket.on("end", () => socket.end());
    socket.on("close", () => {
      if (helloTimer) clearTimeout(helloTimer);
      links.delete(link);
      onClosed(link, link.outcome ?? outcomeOf(failure));
    });
  }

  function onClosed(link: Link, outcome: LinkOutcome): void {
    const { key } = link;
    if (stopped || linksOf(key).length > 0) return;
    settleTests(key, outcome === "connected" ? "unreachable" : outcome);
    if (!friends.has(key)) return;
    onEvent({ type: "status", key, status: outcome });
    scheduleRetry(key, link.outcome ? CUT_OFF_MS : undefined);
  }

  function cutOff(link: Link, outcome: LinkOutcome): void {
    link.outcome = outcome;
    link.socket.destroy();
  }

  function withinRate(link: Link): boolean {
    const now = Date.now();
    const refill = ((now - link.refilledAt) / 1_000) * MESSAGES_PER_SEC;
    link.tokens = Math.min(BURST_MESSAGES, link.tokens + refill) - 1;
    link.refilledAt = now;
    return link.tokens >= 0;
  }

  function onData(link: Link, data: Buffer): void {
    if (link.socket.destroyed) return;
    const message = withinRate(link) ? decodeMessage(data) : null;
    if (!message) cutOff(link, "unreachable");
    else if (message.type === "hello") onHello(link, message.version);
    else if (!link.ready) cutOff(link, "unreachable");
    else if (message.type !== "unknown") onEvent({ type: "message", key: link.key, message });
  }

  function onHello(link: Link, version: number): void {
    if (link.ready) return;
    if (version !== PROTOCOL_VERSION) {
      cutOff(link, "outdated");
      return;
    }
    const other = readyLink(link.key);
    if (other && !replaces(link, other)) {
      link.socket.destroy();
      return;
    }
    link.ready = true;
    other?.socket.destroy();
    clearRetry(link.key);
    settleTests(link.key, "connected");
    onEvent({ type: "status", key: link.key, status: "connected" });
    dropUnwanted(link.key);
  }

  /** Two links that crossed: both sides keep the one the smaller key dialed. A second one
   *  from the same side means the first is dead over there. */
  function replaces(link: Link, other: Link): boolean {
    if (link.initiator === other.initiator) return true;
    return link.initiator === self < link.key;
  }

  /** Closes what this side dialed and no longer needs; the friend closes their own. */
  function dropUnwanted(key: string): void {
    if (wanted.has(key) || tests.has(key)) return;
    for (const link of linksOf(key)) if (link.initiator) link.socket.end();
  }

  return {
    start: (): Promise<void> => server.listen(keyPair),

    setFriends(keys: readonly string[]): void {
      friends = new Set(keys);
      for (const link of links) if (!friends.has(link.key)) link.socket.destroy();
      for (const key of retries.keys()) if (!friends.has(key)) clearRetry(key);
    },

    /** The friends to stay linked with: the ones in the squad. */
    setWanted(keys: readonly string[]): void {
      const before = wanted;
      wanted = new Set(keys);
      for (const key of before) {
        if (wanted.has(key)) continue;
        clearRetry(key);
        dropUnwanted(key);
      }
      for (const key of wanted) {
        if (before.has(key) || linksOf(key).length > 0) continue;
        // Both apps notice the squad within seconds of each other; one waits for the other.
        if (self < key) {
          dial(key);
        } else {
          onEvent({ type: "status", key, status: "connecting" });
          scheduleRetry(key, retryMs[0]);
        }
      }
    },

    send(key: string, message: SquadMessage): void {
      const link = readyLink(key);
      if (!link) return;
      // Figures come again in 2 s; what comes once is worth waiting for a slow link.
      if (link.congested && message.type === "mission") return;
      const data = encodeMessage(message);
      if (data.byteLength > MAX_MESSAGE_BYTES) return;
      link.congested = !link.socket.write(data);
    },

    /** Tries the friend now, whatever the squad. */
    test(key: string): Promise<TestFriendResult> {
      if (readyLink(key)) return Promise.resolve("connected");
      return new Promise((resolve) => {
        const waiting = tests.get(key) ?? new Set();
        const settle = (result: TestFriendResult): void => {
          clearTimeout(timer);
          resolve(result);
          setImmediate(() => dropUnwanted(key));
        };
        const timer = setTimeout(() => {
          waiting.delete(settle);
          if (waiting.size === 0) tests.delete(key);
          settle("unreachable");
        }, TEST_TIMEOUT_MS);
        waiting.add(settle);
        tests.set(key, waiting);
        if (linksOf(key).length === 0) dial(key);
      });
    },

    async stop(): Promise<void> {
      stopped = true;
      for (const key of [...retries.keys()]) clearRetry(key);
      for (const key of [...tests.keys()]) settleTests(key, "unreachable");
      for (const link of links) link.socket.destroy();
      await dht.destroy();
    },
  };
}

export type SquadLinkNode = ReturnType<typeof createSquadLinkNode>;
