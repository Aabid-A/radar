import { describe, expect, it, vi } from "vitest";
import { changeBytes, isStroke, parseMarksChange, type Stroke } from "@/pdf/marks";
import { KEEPALIVE_BYTES, MarksSaver } from "./marks-saver";
import { applyStep, groupByPage, reverse, storableStep, storedWithUnsaved, STROKE_PIECE_POINTS, strokePieces, wholeStrokes, withMarks } from "./marks-by-page";

const m = (id: string, page = 1): Stroke => ({ id, page, kind: "pen", colour: "ink", size: 2, points: [[0, 0, 0.5]] });

describe("marks by page", () => {
  it("keeps the arrays of pages that didn't change", () => {
    const pages = groupByPage([m("a", 1), m("b", 2)]);
    const next = withMarks(pages, [m("c", 2)]);
    expect(next.get(1)).toBe(pages.get(1));
    expect(next.get(2)?.map((x) => x.id)).toEqual(["b", "c"]);
  });

  it("puts a mark back in its place when an erase is undone", () => {
    const pages = groupByPage([m("a"), m("b"), m("c")]);
    const erase = { added: [], removed: [m("b")] };
    const erased = applyStep(pages, erase);
    expect(erased.get(1)?.map((x) => x.id)).toEqual(["a", "c"]);
    expect(applyStep(erased, reverse(erase)).get(1)?.map((x) => x.id)).toEqual(["a", "b", "c"]);
  });

  it("undoes a stroke", () => {
    const draw = { added: [m("a")], removed: [] };
    expect(applyStep(applyStep(groupByPage([]), draw), reverse(draw)).get(1)).toEqual([]);
  });
});

describe("storedWithUnsaved", () => {
  it("shows another device's marks and keeps this device's unsaved ones on top", () => {
    const pages = storedWithUnsaved([m("a"), m("other")], [{ add: [m("mine")], remove: [] }, { add: [], remove: ["a"] }]);
    expect(pages.get(1)?.map((x) => x.id)).toEqual(["mine", "other"]);
  });

  it("is the server's marks when nothing is unsaved", () => {
    expect(storedWithUnsaved([m("a", 2)], []).get(2)?.map((x) => x.id)).toEqual(["a"]);
  });
});

describe("long strokes", () => {
  const long = (n: number): Stroke => ({ id: "0000long-aaaaaaaa", page: 1, kind: "pen", colour: "ink", size: 2.6, points: Array.from({ length: n }, (_, i) => [i * 0.5, 100 + Math.sin(i / 50) * 20, 0.5] as [number, number, number]) });

  it("a stroke of 4,001+ points reaches the server whole and comes back after a reload", async () => {
    vi.useFakeTimers();
    const server = new Map<string, Stroke>();
    const saver = new MarksSaver({
      send: async (change) => {
        const valid = parseMarksChange(change);
        if (!valid) return { ok: false, status: 422 };
        for (const mk of valid.add) if (isStroke(mk)) server.set(mk.id, mk);
        return { ok: true, status: 204 };
      },
      onState: () => {},
    });
    const drawn = long(9000);
    saver.record(storableStep({ added: [drawn], removed: [] }));
    await vi.advanceTimersByTimeAsync(5000);
    vi.useRealTimers();
    const back = [...server.values()];
    expect(back.length).toBeGreaterThan(0);
    // every drawn point is on a saved stroke, and the pieces join end to start
    const saved = new Set(back.flatMap((mk) => mk.points.map((p) => `${p[0]},${p[1]}`)));
    expect(drawn.points.every((p) => saved.has(`${Math.round(p[0] * 100) / 100},${Math.round(p[1] * 100) / 100}`))).toBe(true);
    for (let i = 1; i < back.length; i++) expect(back[i]!.points[0]).toEqual(back[i - 1]!.points.at(-1));
  });
});

describe("strokePieces", () => {
  it("leaves a stroke within the limit alone, and cuts a long one into joined pieces under it", () => {
    const short: Stroke = { ...m("s"), points: [[0, 0, 0.5], [1, 1, 0.5]] };
    expect(strokePieces(short, 3)).toEqual([short]);
    const long: Stroke = { ...m("x"), points: Array.from({ length: 7 }, (_, i) => [i, i, 0.5] as [number, number, number]) };
    const pieces = strokePieces(long, 3);
    expect(pieces.map((p) => p.id)).toEqual(["x", "x-001", "x-002"]);
    expect(pieces.map((p) => p.points.map((pt) => pt[0]))).toEqual([[0, 1, 2], [2, 3, 4], [4, 5, 6]]);
    expect([...pieces.map((p) => p.id)].sort()).toEqual(pieces.map((p) => p.id));
  });
});

describe("erasing a long stroke", () => {
  const long: Stroke = { ...m("0mxlusr9u-6rizxflm"), points: Array.from({ length: 4001 }, (_, i) => [i * 0.1, 50, 0.5] as [number, number, number]) };

  it("removes every piece of the stroke the eraser touches, and undo brings them all back", () => {
    const pieces = storableStep({ added: [long], removed: [] }).added;
    expect(pieces).toHaveLength(3);
    const pages = groupByPage(pieces);
    // the eraser touches only the last piece
    const touched = pieces[2]! as Stroke;
    const erase = { added: [], removed: wholeStrokes(pages.get(1) ?? [], [touched]) };
    const erased = applyStep(pages, erase);
    expect(erased.get(1)).toEqual([]);
    expect(applyStep(erased, reverse(erase)).get(1)?.map((x) => x.id)).toEqual(pieces.map((p) => p.id));
  });

  it("leaves other strokes alone, even ones whose ids start alike", () => {
    const other = m("0mxlusr9u-6rizxflmzz");
    const pieces = strokePieces(long);
    expect(wholeStrokes([...pieces, other], [pieces[0]!]).map((x) => x.id)).toEqual(pieces.map((p) => p.id));
  });
});

describe("STROKE_PIECE_POINTS", () => {
  it("keeps the largest possible piece, as one change, within what a closing page sends with keepalive", () => {
    const worst: Stroke = { ...m("0mxlusr9u-6rizxflm-001"), kind: "highlighter", colour: "yellow", size: 14, points: Array.from({ length: STROKE_PIECE_POINTS }, () => [-12345.67, -12345.67, 0.123] as [number, number, number]) };
    expect(changeBytes({ add: [worst], remove: [] })).toBeLessThanOrEqual(KEEPALIVE_BYTES);
  });
});
