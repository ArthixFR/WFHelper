// hyperdht ships no types; only what the squad link uses is described here.

declare module "hyperdht" {
  import type { Duplex } from "node:stream";

  interface KeyPair {
    publicKey: Buffer;
    secretKey: Buffer;
  }

  interface SecretStream extends Duplex {
    remotePublicKey: Buffer;
    setTimeout(ms: number): void;
    on(event: "open" | "close" | "drain" | "end", listener: () => void): this;
    on(event: "data", listener: (data: Buffer) => void): this;
    on(event: "error", listener: (error: Error & { code?: string }) => void): this;
    on(event: string, listener: (...args: unknown[]) => void): this;
  }

  interface Server {
    listen(keyPair: KeyPair): Promise<void>;
    close(): Promise<void>;
  }

  interface Address {
    host: string;
    port: number;
  }

  class DHT {
    constructor(options?: { bootstrap?: Address[]; ephemeral?: boolean; host?: string });
    static keyPair(seed?: Buffer): KeyPair;
    createServer(
      /** Returning true from `firewall` refuses the caller. */
      options: { firewall: (remotePublicKey: Buffer) => boolean },
      onConnection: (socket: SecretStream) => void,
    ): Server;
    connect(remotePublicKey: Buffer, options: { keyPair: KeyPair }): SecretStream;
    destroy(options?: { force?: boolean }): Promise<void>;
  }

  namespace DHT {
    export type { Address, KeyPair, SecretStream, Server };
  }

  export = DHT;
}

declare module "hyperdht/testnet" {
  import type DHT from "hyperdht";

  function createTestnet(
    size?: number,
  ): Promise<{ bootstrap: DHT.Address[]; destroy(): Promise<void> }>;

  export = createTestnet;
}
