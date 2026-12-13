import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mark, MarksChange } from "@/pdf/marks";
import { MarksSaver, type SaveState } from "./marks-saver";

const m = (id: string): Mark => ({ id, page: 1, kind: "pen", colour: "ink", size: 2, points: [[0, 0, 0.5]] });

function saver(answers: (number | "offline")[]) {
  const sent: MarksChange[] = [];
  const states: SaveState[] = [];
  const s = new MarksSaver({
    send: async (change) => {
      sent.push(change);
      const a = answers.shift() ?? 204;
      if (a === "offline") throw new TypeError("Failed to fetch");
      return { ok: a < 300, status: a };
    },
    onState: (st) => states.push(st),
    saveAfterMs: 600,
    retryAfterMs: 5000,
  });
  return { s, sent, states };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("MarksSaver", () => {
  it("saves a run of strokes in one request, a moment after the last", async () => {
    const { s, sent, states } = saver([]);
    s.record({ added: [m("a")], removed: [] });
    await vi.advanceTimersByTimeAsync(300);
    s.record({ added: [m("b")], removed: [] });
    expect(s.busy).toBe(true);
    await vi.advanceTimersByTimeAsync(600);
    expect(sent).toEqual([{ add: [m("a"), m("b")], remove: [] }]);
    expect(states).toEqual(["saving", "saved"]);
    expect(s.busy).toBe(false);
  });

  it("keeps the marks and retries while the laptop can't be reached", async () => {
    const { s, sent, states } = saver(["offline", 503, 204]);
    s.record({ added: [m("a")], removed: [] });
    await vi.advanceTimersByTimeAsync(600 + 5000 + 5000);
    expect(sent).toHaveLength(3);
    expect(sent[2]).toEqual({ add: [m("a")], remove: [] });
    expect(states).toEqual(["saving", "retrying", "saving", "retrying", "saving", "saved"]);
  });

  it("drops a change the server refuses rather than sending it forever", async () => {
    const { s, sent, states } = saver([422]);
    s.record({ added: [m("a")], removed: [] });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(sent).toHaveLength(1);
    expect(states.at(-1)).toBe("refused");
  });

  it("sends what's pending as the page goes away, and keeps it if that fails", async () => {
    const { s, sent } = saver(["offline"]);
    s.record({ added: [m("a")], removed: [] });
    s.leave();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(1);
    expect(s.busy).toBe(true);
  });
});
