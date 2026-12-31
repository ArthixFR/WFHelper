import DHT from "hyperdht";
import createTestnet from "hyperdht/testnet";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import {
  createSquadLinkNode,
  type LinkEvent,
  type SquadLinkNode,
} from "../../services/squadLinkNode";
import { encodeMessage, PROTOCOL_VERSION, type SquadMessage } from "../../services/squadProtocol";

// Real links between nodes on this machine, over a network of their own.

interface Player {
  key: string;
  seed: Buffer;
  node: SquadLinkNode;
  events: LinkEvent[];
  statuses: () => string[];
  messages: () => SquadMessage[];
}

const OVER: SquadMessage = { type: "mission-over" };
let testnet: Awaited<ReturnType<typeof createTestnet>>;
let players: Player[] = [];
let raw: DHT[] = [];
let nextSeed = 1;

async function player(): Promise<Player> {
  const seed = Buffer.alloc(32, nextSeed++);
  const events: LinkEvent[] = [];
  const node = createSquadLinkNode({
    seed,
    bootstrap: testnet.bootstrap,
    onEvent: (event) => events.push(event),
    retryMs: [150],
    helloTimeoutMs: 400,
  });
  await node.start();
  const made: Player = {
    key: DHT.keyPair(seed).publicKey.toString("hex"),
    seed,
    node,
    events,
    statuses: () => events.flatMap((event) => (event.type === "status" ? [event.status] : [])),
    messages: () => events.flatMap((event) => (event.type === "message" ? [event.message] : [])),
  };
  players.push(made);
  return made;
}

/** A friend whose app says whatever it likes. */
async function rogueLink(rogue: Player, victim: Player): Promise<DHT.SecretStream> {
  await rogue.node.stop();
  const dht = new DHT({ bootstrap: testnet.bootstrap, ephemeral: true, host: "127.0.0.1" });
  raw.push(dht);
  const socket = dht.connect(Buffer.from(victim.key, "hex"), { keyPair: DHT.keyPair(rogue.seed) });
  socket.on("error", () => {});
  await new Promise<void>((resolve) => socket.on("open", resolve));
  return socket;
}

const closed = (socket: DHT.SecretStream) =>
  vi.waitFor(() => expect(socket.destroyed).toBe(true), { timeout: 5_000 });

describe("squad link", () => {
  beforeAll(async () => {
    testnet = await createTestnet(3);
  });
  afterEach(async () => {
    await Promise.all([...players.map(({ node }) => node.stop()), ...raw.map((d) => d.destroy())]);
    players = [];
    raw = [];
  });
  afterAll(() => testnet.destroy());

  it("links two friends who both want it, once, and carries messages both ways", async () => {
    const [a, b] = [await player(), await player()];
    a.node.setFriends([b.key]);
    b.node.setFriends([a.key]);
    a.node.setWanted([b.key]);
    b.node.setWanted([a.key]);
    await vi.waitFor(() => {
      expect(a.statuses().at(-1)).toBe("connected");
      expect(b.statuses().at(-1)).toBe("connected");
    });
    // Past the time the other side would have dialed too, and past the one to say hello in.
    const before = [a.statuses().length, b.statuses().length];
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect([a.statuses().length, b.statuses().length]).toEqual(before);
    a.node.send(b.key, OVER);
    b.node.send(a.key, OVER);
    await vi.waitFor(() => {
      expect(a.messages()).toEqual([OVER]);
      expect(b.messages()).toEqual([OVER]);
    });
  });

  it("refuses someone the other side has not added, and links once they are", async () => {
    const [a, b] = [await player(), await player()];
    a.node.setFriends([b.key]);
    expect(await a.node.test(b.key)).toBe("unreachable");
    expect(b.events).toEqual([]);
    b.node.setFriends([a.key]);
    expect(await a.node.test(b.key)).toBe("connected");
  });

  it("tells a friend whose app is closed", async () => {
    const a = await player();
    const gone = DHT.keyPair(Buffer.alloc(32, 200)).publicKey.toString("hex");
    a.node.setFriends([gone]);
    expect(await a.node.test(gone)).toBe("offline");
  });

  it("comes back by itself after the friend's app restarted", async () => {
    const [a, b] = [await player(), await player()];
    a.node.setFriends([b.key]);
    b.node.setFriends([a.key]);
    a.node.setWanted([b.key]);
    await vi.waitFor(() => expect(a.statuses().at(-1)).toBe("connected"));
    await b.node.stop();
    await vi.waitFor(() => expect(a.statuses().at(-1)).not.toBe("connected"), { timeout: 5_000 });
    const again = createSquadLinkNode({
      seed: b.seed,
      bootstrap: testnet.bootstrap,
      onEvent: () => {},
    });
    players.push({ ...b, node: again });
    again.setFriends([a.key]);
    await again.start();
    await vi.waitFor(() => expect(a.statuses().at(-1)).toBe("connected"), { timeout: 15_000 });
  });

  it("drops a friend at once when they are removed", async () => {
    const [a, b] = [await player(), await player()];
    a.node.setFriends([b.key]);
    b.node.setFriends([a.key]);
    a.node.setWanted([b.key]);
    await vi.waitFor(() => expect(b.statuses().at(-1)).toBe("connected"));
    b.node.setFriends([]);
    await vi.waitFor(() => expect(a.statuses()).toContain("unreachable"), { timeout: 5_000 });
    a.node.send(b.key, OVER);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(b.messages()).toEqual([]);
  });

  it("cuts off a friend's app that keeps silent, skips the hello, sends junk or floods", async () => {
    const [victim, rogue] = [await player(), await player()];
    victim.node.setFriends([rogue.key]);
    const hello = encodeMessage({ type: "hello", version: PROTOCOL_VERSION });

    const mute = await rogueLink(rogue, victim);
    await closed(mute);

    const rude = await rogueLink(rogue, victim);
    rude.write(encodeMessage(OVER));
    await closed(rude);
    expect(victim.messages()).toEqual([]);

    const junk = await rogueLink(rogue, victim);
    junk.write(hello);
    // What a later version may say is skipped; a broken message is not.
    junk.write(Buffer.from('{"type":"later"}'));
    junk.write(Buffer.from('{"type":"hits","hits":"all"}'));
    await closed(junk);
    expect(victim.messages()).toEqual([]);

    const flood = await rogueLink(rogue, victim);
    flood.write(hello);
    for (let i = 0; i < 500; i++) flood.write(encodeMessage(OVER));
    await closed(flood);
    expect(victim.messages().length).toBeLessThan(100);
  });

  it("names a friend whose app speaks another version", async () => {
    const [victim, rogue] = [await player(), await player()];
    victim.node.setFriends([rogue.key]);
    const old = await rogueLink(rogue, victim);
    old.write(encodeMessage({ type: "hello", version: 99 }));
    await vi.waitFor(() => expect(victim.statuses()).toContain("outdated"));
  });
});
