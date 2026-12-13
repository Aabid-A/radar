import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MARK_LIMITS, parseMarksChange, type Mark, type MarksChange, type Stroke } from "@/pdf/marks";
import { storableStep, STROKE_PIECE_POINTS } from "./marks-by-page";
import { KEEPALIVE_BYTES, MarksSaver, type SaveState } from "./marks-saver";

const m = (id: string): Stroke => ({ id, page: 1, kind: "pen", colour: "ink", size: 2, points: [[0, 0, 0.5]] });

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

  it("settles: sends what's pending at once and waits for the server to have it", async () => {
    const { s, sent } = saver([]);
    s.record({ added: [m("a")], removed: [] });
    expect(await s.settle()).toBe(true);
    expect(sent).toEqual([{ add: [m("a")], remove: [] }]);
    expect(s.busy).toBe(false);
  });

  it("settles after a save under way, then sends what was made meanwhile", async () => {
    let answer: (status: number) => void = () => {};
    const sent: MarksChange[] = [];
    const s = new MarksSaver({
      send: (change) => {
        sent.push(change);
        return sent.length === 1 ? new Promise((r) => (answer = (status) => r({ ok: true, status }))) : Promise.resolve({ ok: true, status: 204 });
      },
      onState: () => {},
    });
    s.record({ added: [m("a")], removed: [] });
    void s.flush();
    s.record({ added: [m("b")], removed: [] });
    const settled = s.settle();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(1);
    answer(204);
    expect(await settled).toBe(true);
    expect(sent).toEqual([{ add: [m("a")], remove: [] }, { add: [m("b")], remove: [] }]);
  });

  it("tries again at once while settling, and says so when the laptop still can't be reached", async () => {
    const recovers = saver(["offline", 204]);
    recovers.s.record({ added: [m("a")], removed: [] });
    expect(await recovers.s.settle()).toBe(true);
    expect(recovers.sent).toHaveLength(2);

    const asleep = saver(["offline", "offline", "offline", "offline"]);
    asleep.s.record({ added: [m("a")], removed: [] });
    expect(await asleep.s.settle()).toBe(false);
    expect(asleep.s.busy).toBe(true);
    expect(asleep.states.at(-1)).toBe("retrying");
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

  it("says so when a part sent as the page went away is refused, and keeps saying it after the next save", async () => {
    const { s, sent, states } = saver([422, 204]);
    s.record({ added: [m("a")], removed: [] });
    s.leave(); // the iPad switches apps: the page is hidden, still alive to hear the answer
    await vi.advanceTimersByTimeAsync(0);
    expect(sent).toHaveLength(1);
    expect(states.at(-1)).toBe("refused");
    // back on the page, the next stroke saves; the refused one is still not on the laptop
    s.record({ added: [m("b")], removed: [] });
    await vi.advanceTimersByTimeAsync(600);
    expect(sent).toHaveLength(2);
    expect(states.at(-1)).toBe("refused");
    // a later save, with nothing refused since the reader was told, is saved
    s.record({ added: [m("c")], removed: [] });
    await vi.advanceTimersByTimeAsync(600);
    expect(states.at(-1)).toBe("saved");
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

describe("MarksSaver and the order of saves", () => {
  it("never lets an undone stroke come back: a save after the page returns waits for the one sent as it left", async () => {
    // a fake server that applies changes in the order they arrive; the first request is slow
    const server = new Set<string>();
    let first = true;
    const s = new MarksSaver({
      send: async (change) => {
        const delay = first ? 3000 : 10;
        first = false;
        await new Promise((r) => setTimeout(r, delay));
        for (const id of change.remove) server.delete(id);
        for (const mk of change.add) server.add(mk.id);
        return { ok: true, status: 204 };
      },
      onState: () => {},
    });
    s.record({ added: [m("a")], removed: [] });
    s.leave(); // the tab is hidden: "add a" goes out, slowly
    s.record({ added: [], removed: [m("a")] }); // back on the page, the stroke is undone
    void s.flush();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(server.has("a")).toBe(false);
  });
});

describe("MarksSaver and a long stroke as the page closes", () => {
  it("sends a full piece with long decimals with keepalive", async () => {
    const sent: { keepalive: boolean; points: number; bytes: number }[] = [];
    const s = new MarksSaver({
      send: async (change, keepalive) => {
        sent.push({ keepalive, points: change.add.reduce((n, mk) => n + ("points" in mk ? mk.points.length : 0), 0), bytes: JSON.stringify(change).length });
        return { ok: true, status: 204 };
      },
      onState: () => {},
    });
    // as a Pencil gives them: page coordinates with every decimal a division leaves
    const drawn: Stroke = { ...m("0mxlusr9u-6rizxflm"), size: 2.6, points: Array.from({ length: 4001 }, (_, i) => [1234.5678901234 + i / 3, 987.6543210987 + i / 7, 0.123456789] as [number, number, number]) };
    s.record(storableStep({ added: [drawn], removed: [] }));
    s.leave();
    await vi.advanceTimersByTimeAsync(0);
    const full = sent.find((x) => x.points >= STROKE_PIECE_POINTS);
    expect(full?.keepalive).toBe(true);
    expect(full!.bytes).toBeLessThanOrEqual(KEEPALIVE_BYTES);
  });
});

describe("MarksSaver and notes at the longest text", () => {
  // the worst case for size: every character escaped in JSON (\u0001 is 6 bytes) or 3 bytes of UTF-8
  const note = (id: string, char: string): Mark => ({ id, page: 1, kind: "note", x: 612, y: 792, text: char.repeat(MARK_LIMITS.noteText) });

  it("sends each note with keepalive as the page closes, and the server takes every one", async () => {
    const sent: { keepalive: boolean; change: MarksChange; bytes: number }[] = [];
    const s = new MarksSaver({
      send: async (change, keepalive) => {
        sent.push({ keepalive, change, bytes: new TextEncoder().encode(JSON.stringify(change)).length });
        return { ok: true, status: 204 };
      },
      onState: () => {},
    });
    const notes = [note("n1", "\u0001"), note("n2", "字"), note("n3", "a")];
    s.record({ added: notes, removed: [] });
    s.leave();
    await vi.advanceTimersByTimeAsync(0);
    for (const x of sent) {
      expect(x.bytes).toBeLessThanOrEqual(KEEPALIVE_BYTES);
      expect(parseMarksChange(x.change)).toBeDefined();
    }
    expect(sent.flatMap((x) => x.change.add)).toEqual(notes);
    // the escaped note (24 KB), the CJK one (12 KB) and the plain one (4 KB) all fit the 60 KB a closing page sends
    expect(sent.every((x) => x.keepalive)).toBe(true);
    expect(s.busy).toBe(false);
  });
});

describe("MarksSaver and a text highlight at its limits", () => {
  // the most rectangles, each number as long as the server allows, and the longest text in 3-byte characters
  const widest = (id: string): Mark => ({
    id,
    page: MARK_LIMITS.page,
    kind: "text-highlight",
    colour: "yellow",
    rects: Array.from({ length: MARK_LIMITS.highlightRects }, () => [-19999.99, -19999.99, 19999.99, 19999.99]),
    text: "字".repeat(MARK_LIMITS.highlightText),
  });

  it("sends it with keepalive as the page closes, and the server takes it", async () => {
    const sent: { keepalive: boolean; change: MarksChange; bytes: number }[] = [];
    const s = new MarksSaver({
      send: async (change, keepalive) => {
        sent.push({ keepalive, change, bytes: new TextEncoder().encode(JSON.stringify(change)).length });
        return { ok: true, status: 204 };
      },
      onState: () => {},
    });
    const highlights = [widest("0mxlusr9u-aaaaaaaa")];
    s.record(storableStep({ added: highlights, removed: [] }));
    s.leave();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.flatMap((x) => x.change.add)).toEqual(highlights);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.keepalive).toBe(true);
    expect(sent[0]!.bytes).toBeLessThanOrEqual(KEEPALIVE_BYTES);
    expect(parseMarksChange(sent[0]!.change)).toEqual(sent[0]!.change);
    expect(s.busy).toBe(false);
  });
});
