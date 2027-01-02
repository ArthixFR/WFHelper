import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createRewardWatch } from "../../ipc/overlay/rewardWatch";

const cards = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    uniqueName: `/Lotus/${index}`,
    name: `${index}`,
  }));

describe("the reward watch", () => {
  const onDone = vi.fn();
  const readSelected = vi.fn<(count: number) => Promise<number | null>>();
  let wanted = true;
  const start = () =>
    createRewardWatch({
      isWanted: () => wanted,
      readSelected,
      onDone,
      log: { info: () => {}, warn: () => {} },
    });

  beforeEach(() => {
    vi.useFakeTimers();
    wanted = true;
    onDone.mockClear();
    readSelected.mockReset().mockResolvedValue(null);
  });
  afterEach(() => void vi.useRealTimers());

  it("keeps the last selection read before the screen closed", async () => {
    readSelected.mockResolvedValueOnce(0).mockResolvedValueOnce(2).mockResolvedValueOnce(null);
    const watch = start();
    watch.onScreenOpened();
    watch.onCardsRead(cards(4));
    await vi.advanceTimersByTimeAsync(2_500);
    watch.onScreenClosed();
    expect(onDone).toHaveBeenCalledExactlyOnceWith(cards(4), 2);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(readSelected).toHaveBeenCalledTimes(3);
    watch.onScreenClosed();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("needs no capture for a lone card", () => {
    const watch = start();
    watch.onScreenOpened();
    watch.onCardsRead(cards(1));
    watch.onScreenClosed();
    expect(readSelected).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledWith(cards(1), 0);
  });

  it("ends on its own when the close line is lost, and survives a failed capture", async () => {
    readSelected.mockRejectedValueOnce(new Error("no frame")).mockResolvedValue(1);
    const watch = start();
    watch.onScreenOpened();
    watch.onCardsRead(cards(2));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(onDone).toHaveBeenCalledExactlyOnceWith(cards(2), 1);
  });

  it("drops a capture that ends after its screen", async () => {
    let answer: (index: number) => void = () => {};
    readSelected.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const watch = start();
    watch.onScreenOpened();
    watch.onCardsRead(cards(3));
    watch.onScreenOpened();
    answer(2);
    await vi.advanceTimersByTimeAsync(0);
    watch.onCardsRead(cards(1));
    watch.onScreenClosed();
    expect(onDone.mock.calls).toEqual([
      [cards(3), null],
      [cards(1), 0],
    ]);
  });

  it("waits for the cards of a screen that closed before they were read", () => {
    const watch = start();
    watch.onScreenOpened();
    watch.onScreenClosed();
    expect(onDone).not.toHaveBeenCalled();
    watch.onCardsRead(cards(1));
    expect(onDone).toHaveBeenCalledExactlyOnceWith(cards(1), 0);
    watch.onScreenOpened();
    watch.onScreenClosed();
    watch.onCardsUnreadable();
    expect(onDone).toHaveBeenLastCalledWith([], null);
    watch.onScreenOpened();
    watch.onCardsUnreadable();
    expect(onDone).toHaveBeenCalledTimes(2);
    watch.onScreenClosed();
    expect(onDone).toHaveBeenCalledTimes(3);
  });

  it("stays idle without a plan or for a plain pause", () => {
    const watch = start();
    watch.onScreenOpened();
    watch.onNotAScreen();
    watch.onScreenClosed();
    wanted = false;
    watch.onScreenOpened();
    watch.onCardsRead(cards(2));
    watch.onScreenClosed();
    expect(readSelected).not.toHaveBeenCalled();
    expect(onDone).not.toHaveBeenCalled();
  });
});
