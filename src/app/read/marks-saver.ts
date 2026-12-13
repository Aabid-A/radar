import { PendingMarks, type MarksChange } from "@/pdf/marks";
import type { Step } from "./marks-by-page";

/** "retrying": the laptop couldn't be reached; the marks are kept here and sent again. "refused": the server said no. */
export type SaveState = "saved" | "saving" | "retrying" | "refused";

export type SaverDeps = {
  /** Sends a change to the server; `keepalive` as the page goes away. */
  send: (change: MarksChange, keepalive: boolean) => Promise<{ ok: boolean; status: number }>;
  onState: (state: SaveState) => void;
  /** How long after the last change to save, so a run of strokes goes in one request. */
  saveAfterMs?: number;
  /** How long to wait before trying again when a save didn't reach the laptop. */
  retryAfterMs?: number;
};

/**
 * Saves the reader's marks on its own: a moment after the last change, retried until it reaches the laptop, and once
 * more as the page goes away. One request at a time; changes made meanwhile go in the next.
 */
export class MarksSaver {
  private pending = new PendingMarks();
  private sending = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly saveAfterMs: number;
  private readonly retryAfterMs: number;

  constructor(private readonly deps: SaverDeps) {
    this.saveAfterMs = deps.saveAfterMs ?? 600;
    this.retryAfterMs = deps.retryAfterMs ?? 5000;
  }

  /** Whether some change hasn't reached the server yet. */
  get busy(): boolean {
    return this.sending || this.pending.size > 0;
  }

  record(step: Step): void {
    for (const m of step.removed) this.pending.remove(m.id);
    for (const m of step.added) this.pending.add(m);
    this.later(this.saveAfterMs);
  }

  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (this.sending || this.pending.size === 0) return;
    const change = this.pending.take();
    this.sending = true;
    this.deps.onState("saving");
    let status = 0;
    try {
      status = (await this.deps.send(change, false)).status;
    } catch {
      // offline, or the laptop asleep: kept and retried
    } finally {
      this.sending = false;
    }
    const ok = status >= 200 && status < 300;
    // a 4xx other than a timeout or a rate limit won't change on a retry: that change is dropped, not sent forever
    const refused = status >= 400 && status < 500 && status !== 408 && status !== 429;
    if (!ok && !refused) {
      this.pending.restore(change);
      this.deps.onState("retrying");
      this.later(this.retryAfterMs);
    } else if (this.pending.size > 0) {
      this.later(this.saveAfterMs);
    } else {
      this.deps.onState(refused ? "refused" : "saved");
    }
  }

  /** The page is going away: send what's pending with keepalive. If that fails, it is kept for when the page returns. */
  leave(): void {
    clearTimeout(this.timer);
    if (this.pending.size === 0) return;
    const change = this.pending.take();
    this.deps.send(change, true).then(
      (res) => void (!res.ok && this.pending.restore(change)),
      () => this.pending.restore(change),
    );
  }

  dispose(): void {
    clearTimeout(this.timer);
  }

  private later(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }
}
