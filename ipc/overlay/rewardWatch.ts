// Follows the relic reward screen until it closes, to know which card the player took: the
// selection can change up to the last second, so the last one read counts.

const WATCH_EVERY_MS = 900;
/** The vote lasts 15 s; past this the close line was lost. */
const WATCH_MAX_MS = 17_000;

export interface WatchedCard {
  uniqueName: string | null;
  name: string;
  displayName?: string;
}

interface RewardWatchDeps {
  /** Only a player with a plan needs to know. */
  isWanted: () => boolean;
  /** Index of the selected card of `count`; null when the capture does not tell. */
  readSelected: (count: number) => Promise<number | null>;
  onDone: (cards: WatchedCard[], selected: number | null) => void;
  log: { info: (...args: unknown[]) => void; warn: (...args: unknown[]) => void };
}

export type RewardWatch = ReturnType<typeof createRewardWatch>;

export function createRewardWatch({ isWanted, readSelected, onDone, log }: RewardWatchDeps) {
  let cards: WatchedCard[] | null = null;
  let selected: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** Each screen has its own, so a capture that ends late cannot speak for the next one. */
  let screen = 0;
  let open = false;
  /** Closed while its cards were still being read, as a quick solo choice does. */
  let closing = false;
  /** No cards will come for this screen. */
  let unreadable = false;

  function stopTimer(): void {
    if (timer) clearTimeout(timer);
    timer = null;
  }

  function finish(): void {
    if (!open) return;
    open = false;
    closing = false;
    stopTimer();
    log.info(
      `[RewardWatch] screen closed: ${cards?.length ?? 0} card(s), selected=${selected ?? "unknown"}`,
    );
    onDone(cards ?? [], selected);
  }

  async function look(mine: number, startedAt: number): Promise<void> {
    timer = null;
    if (!cards) return;
    try {
      const read = await readSelected(cards.length);
      if (mine !== screen || !open) return;
      if (read !== null) selected = read;
    } catch (err) {
      log.warn("[RewardWatch] capture failed:", err instanceof Error ? err.message : err);
      if (mine !== screen || !open) return;
    }
    if (Date.now() - startedAt >= WATCH_MAX_MS) {
      finish();
      return;
    }
    timer = setTimeout(() => void look(mine, startedAt), WATCH_EVERY_MS);
  }

  return {
    /** The reward screen came up; its cards are not read yet. */
    onScreenOpened(): void {
      finish();
      if (!isWanted()) return;
      screen += 1;
      cards = null;
      selected = null;
      closing = false;
      unreadable = false;
      open = true;
    },

    onCardsRead(read: WatchedCard[]): void {
      if (!open || cards || read.length === 0) return;
      cards = read;
      // A lone card needs no choice, and a solo relic's screen has only that one.
      if (read.length === 1) selected = 0;
      if (closing) finish();
      else if (read.length > 1) void look(screen, Date.now());
    },

    onCardsUnreadable(): void {
      unreadable = true;
      if (closing) finish();
    },

    /** A pause the trigger took for a reward screen. */
    onNotAScreen(): void {
      open = false;
      closing = false;
      stopTimer();
    },

    onScreenClosed(): void {
      if (open && !cards && !unreadable) closing = true;
      else finish();
    },
  };
}
