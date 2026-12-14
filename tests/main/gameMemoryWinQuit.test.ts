import { describe, expect, it, vi } from "vitest";

vi.mock(
  "../../services/win32Process",
  async () => (await import("./win32MemoryFake")).win32ProcessMock,
);

import { readGameAuthzWin, stopGameMemoryReads } from "../../services/gameMemoryWin";
import { createWin32Fake } from "./win32MemoryFake";

// Its own file: stopping is for the rest of the process, as it is at app quit.
describe("Windows game-memory scan at quit", () => {
  it("waits for the read in flight and starts no other", async () => {
    const { api } = createWin32Fake([
      {
        pid: 42,
        regions: [
          { base: 0n, contents: Buffer.alloc(4096) },
          { base: 4096n, contents: Buffer.alloc(4096) },
        ],
      },
    ]);
    const realRead = api.ReadProcessMemory.async.getMockImplementation()!;
    let finishRead: (() => void) | undefined;
    api.ReadProcessMemory.async.mockImplementationOnce((...args: unknown[]) => {
      finishRead = () => realRead(...args);
    });

    const scan = readGameAuthzWin(api as never);
    await vi.waitFor(() => expect(finishRead).toBeDefined());
    let stopped = false;
    const stopping = stopGameMemoryReads().then(() => (stopped = true));
    await new Promise((resolve) => setImmediate(resolve));
    expect(stopped).toBe(false);

    finishRead!();
    await stopping;
    await expect(scan).resolves.toEqual({ authz: null, reason: "stopped" });
    expect(api.ReadProcessMemory.async).toHaveBeenCalledTimes(1);
  });
});
