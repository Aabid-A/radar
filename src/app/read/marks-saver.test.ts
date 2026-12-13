import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseMarksChange, type Mark, type MarksChange } from "@/pdf/marks";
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

describe("MarksSaver with big changes", () => {
  const long = (id: string): Mark => ({ id, page: 1, kind: "pen", colour: "ink", size: 2.6, points: Array.from({ length: 4000 }, (_, i) => [100.12 + i / 10, 200.34 + (i % 7), 0.512] as [number, number, number]) });

  it("never drops a change too big for one save: 600 erased marks all reach the server", async () => {
    const stored = new Set<string>(Array.from({ length: 600 }, (_, i) => `m${i}`));
    const states: SaveState[] = [];
    const s = new MarksSaver({
      // answers as the real route does: parseMarksChange refuses more than MARK_LIMITS.perSave items
      send: async (change) => {
        if (!parseMarksChange(change)) return { ok: false, status: 422 };
        for (const id of change.remove) stored.delete(id);
        return { ok: true, status: 204 };
      },
      onState: (st) => states.push(st),
    });
    s.record({ added: [], removed: [...stored].map((id) => m(id)) });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(stored.size).toBe(0);
    expect(states.at(-1)).toBe("saved");
  });

  it("keeps every keepalive send under 64 KiB when the page closes with long strokes pending", async () => {
    const sent: { bytes: number; keepalive: boolean; change: MarksChange }[] = [];
    const s = new MarksSaver({
      send: async (change, keepalive) => {
        sent.push({ bytes: new TextEncoder().encode(JSON.stringify(change)).byteLength, keepalive, change });
        return { ok: true, status: 204 };
      },
      onState: () => {},
    });
    for (const id of ["a", "b", "c", "d"]) s.record({ added: [long(id)], removed: [] });
    s.leave();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.filter((x) => x.keepalive).every((x) => x.bytes <= 64 * 1024)).toBe(true);
    expect(sent.flatMap((x) => x.change.add.map((mk) => mk.id)).sort()).toEqual(["a", "b", "c", "d"]);
  });
});
