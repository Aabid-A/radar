import { changeBytes, PendingMarks, splitChange, type MarksChange } from "@/pdf/marks";
import type { Step } from "./marks-by-page";

/** "retrying": the laptop couldn't be reached; the marks are kept here and sent again. "refused": the server said no. */
export type SaveState = "saved" | "saving" | "retrying" | "refused";

/** One save request: well under the server's limits (MARK_LIMITS.perSave items, 2 MB). */
export const SAVE_LIMITS = { items: 200, bytes: 512 * 1024 } as const;
/**
 * Browsers refuse keepalive requests over 64 KiB in all, so the last save as a page closes stays under this. What
 * doesn't fit goes as a plain request, which still finishes when the tab is only hidden (another app on the iPad).
 */
export const KEEPALIVE_BYTES = 60 * 1024;

export type SaverDeps = {
  /** Sends a change to the server; `keepalive` as the page goes away. */
  send: (change: MarksChange, keepalive: boolean) => Promise<{ ok: boolean; status: number }>;
  onState: (state: SaveState) => void;
  /** How long after the last change to save, so a run of strokes goes in one request. */
  saveAfterMs?: number;
  /** How long to wait before trying again when a save didn't reach the laptop. */
  retryAfterMs?: number;
};

/** The marks a change is about. */
const idsOf = (change: MarksChange): string[] => [...change.remove, ...change.add.map((m) => m.id)];

const ok = (status: number) => status >= 200 && status < 300;
/** A 4xx other than a timeout or a rate limit won't change on a retry. */
const refused = (status: number) => status >= 400 && status < 500 && status !== 408 && status !== 429;

/**
 * Saves the reader's marks on its own: a moment after the last change, in requests small enough for the server,
 * retried until they reach the laptop, and once more as the page goes away. Knows every change not yet saved, so
 * marks from another device can be shown without hiding the reader's own.
 */
export class MarksSaver {
  private pending = new PendingMarks();
  private sending = false;
  /** Requests sent and not yet answered, with their answers to come. */
  private inFlight = new Map<MarksChange, Promise<number>>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The save under way, if one is. */
  private running: Promise<void> | undefined;
  private readonly saveAfterMs: number;
  /**
   * A change was refused and the next save to end must say so: a part refused while the page was hidden is then still
   * said when the reader is back, rather than "saved" covering it.
   */
  private dropped = false;
  private readonly retryAfterMs: number;

  constructor(private readonly deps: SaverDeps) {
    this.saveAfterMs = deps.saveAfterMs ?? 600;
    this.retryAfterMs = deps.retryAfterMs ?? 5000;
  }

  /** Whether some change hasn't reached the server yet. */
  get busy(): boolean {
    return this.sending || this.inFlight.size > 0 || this.pending.size > 0;
  }

  /** Every change not yet confirmed by the server, oldest first: sent and waiting, then pending. */
  unsaved(): MarksChange[] {
    return [...this.inFlight.keys(), this.pending.peek()];
  }

  record(step: Step): void {
    for (const m of step.removed) this.pending.remove(m.id);
    for (const m of step.added) this.pending.add(m);
    this.later(this.saveAfterMs);
  }

  /** Sends what's pending now. While a save is under way, waits for that one; what it leaves waits its turn. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.running ??= this.sendPending().finally(() => (this.running = undefined));
    return this.running;
  }

  /**
   * Sends every change now and waits until the server has them all, trying again at once if the laptop can't be
   * reached, a few times. True when nothing is left unsaved; false if something still is (the laptop asleep, say).
   */
  async settle(): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt++) {
      await this.running;
      // saves sent as the page was hidden
      await Promise.allSettled(this.inFlight.values());
      if (!this.busy) return true;
      await this.flush();
    }
    return !this.busy;
  }

  private async sendPending(): Promise<void> {
    if (this.sending || this.pending.size === 0) return;
    // A save sent as the page left may still be on its way. Sent now, this one could overtake it, and an "add" landing
    // after its "remove" would bring an undone stroke back. So it waits its turn.
    if (this.inFlight.size > 0) {
      await Promise.allSettled(this.inFlight.values());
      if (this.sending) return;
    }
    const parts = splitChange(this.pending.take(), SAVE_LIMITS);
    this.sending = true;
    this.deps.onState("saving");
    let dropped = false;
    try {
      for (let i = 0; i < parts.length; i++) {
        const status = await this.sendTracked(parts[i]!, false);
        if (refused(status)) {
          dropped = true;
          continue;
        }
        if (!ok(status)) {
          // this part and the ones after it wait for the next try
          for (const p of parts.slice(i).reverse()) this.pending.restore(p);
          this.deps.onState("retrying");
          this.later(this.retryAfterMs);
          return;
        }
      }
    } finally {
      this.sending = false;
    }
    this.dropped ||= dropped;
    if (this.pending.size > 0) return this.later(this.saveAfterMs);
    const report = this.dropped;
    this.dropped = false;
    this.deps.onState(report ? "refused" : "saved");
  }

  /**
   * The page is going away: sends what's pending, with keepalive for as much as fits in the browser's 64 KiB.
   * Whatever fails is kept for when the page returns. A part the server refuses is said at once ("refused"): a page
   * only hidden (another app on the iPad) shows it when the reader is back. A tab closed for good can't hear the
   * answer, so the laptop logs every refused save (src/app/marks).
   */
  leave(): void {
    clearTimeout(this.timer);
    if (this.pending.size === 0) return;
    let budget = KEEPALIVE_BYTES;
    const busyIds = new Set([...this.inFlight.keys()].flatMap(idsOf));
    const earlier = Promise.allSettled(this.inFlight.values());
    for (const part of splitChange(this.pending.take(), { items: SAVE_LIMITS.items, bytes: KEEPALIVE_BYTES })) {
      const bytes = changeBytes(part);
      const keepalive = bytes <= budget;
      if (keepalive) budget -= bytes;
      // a part about a mark still on its way waits for it, so the two land in the order they were made
      const after = idsOf(part).some((id) => busyIds.has(id)) ? earlier : Promise.resolve();
      void after
        .then(() => this.sendTracked(part, keepalive))
        .then((status) => {
          if (refused(status)) {
            this.dropped = true;
            this.deps.onState("refused");
          } else if (!ok(status)) this.pending.restore(part);
        });
    }
  }

  dispose(): void {
    clearTimeout(this.timer);
  }

  /** Sends one part, keeping it among the unsaved until the answer. 0 when the request didn't get an answer. */
  private sendTracked(part: MarksChange, keepalive: boolean): Promise<number> {
    const answer = this.deps.send(part, keepalive).then(
      (res) => res.status,
      () => 0, // offline, or the laptop asleep
    );
    this.inFlight.set(part, answer);
    return answer.finally(() => this.inFlight.delete(part));
  }

  private later(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }
}
