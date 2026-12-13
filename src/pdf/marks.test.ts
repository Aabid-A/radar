import { describe, expect, it } from "vitest";
import { changeBytes, newMarkId, parseMark, parseMarksChange, splitChange, PendingMarks, toPagePoint, touchesStroke, isStroke, MARK_LIMITS, type Mark, type Stroke } from "./marks";

const stroke = (over: Partial<Stroke> = {}): Stroke => ({ id: "s1", page: 1, kind: "pen", colour: "ink", size: 2, points: [[10, 10, 0.5], [50, 10, 0.6]], ...over });

describe("parseMark", () => {
  it("keeps a valid stroke, rounding its numbers and clamping pressure", () => {
    expect(parseMark({ ...stroke(), points: [[10.123456, 20.987654, 1.4]] })).toEqual({ ...stroke(), points: [[10.12, 20.99, 1]] });
  });

  it.each([
    ["no id", { id: "" }],
    ["an id with odd characters", { id: "a/b" }],
    ["page 0", { page: 0 }],
    ["a fractional page", { page: 1.5 }],
    ["an unknown kind", { kind: "laser" }],
    ["a pen in a highlighter colour", { colour: "yellow" }],
    ["no points", { points: [] }],
    ["a point that isn't a number", { points: [[1, "2", 0.5]] }],
    ["a point far off the page", { points: [[1e9, 0, 0.5]] }],
    ["an infinite size", { size: Infinity }],
  ])("refuses %s", (_name, over) => expect(parseMark({ ...stroke(), ...over })).toBeUndefined());

  it("refuses something that isn't an object", () => expect(parseMark("stroke")).toBeUndefined());
});

describe("parseMark for a note", () => {
  const note = { id: "n1", page: 2, kind: "note", x: 100.123, y: 200.987, text: "See fig. 4" };

  it("keeps a valid note, rounding its spot", () => {
    expect(parseMark(note)).toEqual({ ...note, x: 100.12, y: 200.99 });
  });

  it("keeps text at the limit, in any script", () => {
    expect(parseMark({ ...note, text: "字".repeat(MARK_LIMITS.noteText) })).toBeDefined();
  });

  it.each([
    ["no text", { text: "" }],
    ["text of only spaces", { text: " \n\t" }],
    ["text past the limit", { text: "a".repeat(MARK_LIMITS.noteText + 1) }],
    ["text that isn't a string", { text: 42 }],
    ["no spot", { x: undefined }],
    ["a spot far off the page", { y: -1e9 }],
  ])("refuses %s", (_name, over) => expect(parseMark({ ...note, ...over })).toBeUndefined());

  it("doesn't carry a stroke's fields onto a note", () => {
    expect(parseMark({ ...note, colour: "red", points: [] })).toEqual({ ...note, x: 100.12, y: 200.99 });
  });
});

describe("parseMark for a text highlight", () => {
  const highlight = { id: "h1", page: 4, kind: "text-highlight", colour: "pink", rects: [[72.123, 100.456, 200, 10.2], [72, 112, 80.004, 10]], text: "the selected words" };

  it("keeps a valid highlight, rounding its rectangles", () => {
    expect(parseMark(highlight)).toEqual({ ...highlight, rects: [[72.12, 100.46, 200, 10.2], [72, 112, 80, 10]] });
  });

  it("keeps a highlight at its limits, in any script", () => {
    const rects = Array.from({ length: MARK_LIMITS.highlightRects }, () => [1, 2, 3, 4]);
    expect(parseMark({ ...highlight, rects, text: "字".repeat(MARK_LIMITS.highlightText) })).toBeDefined();
  });

  it("keeps a highlight whose words couldn't be read, such as a formula", () => {
    expect(parseMark({ ...highlight, text: "" })).toBeDefined();
  });

  it.each([
    ["a pen's colour", { colour: "ink" }],
    ["no rectangles", { rects: [] }],
    ["too many rectangles", { rects: Array.from({ length: MARK_LIMITS.highlightRects + 1 }, () => [1, 2, 3, 4]) }],
    ["a rectangle of three numbers", { rects: [[1, 2, 3]] }],
    ["a rectangle with no width", { rects: [[1, 2, 0, 4]] }],
    ["a rectangle narrower than what is stored", { rects: [[1, 2, 0.004, 4]] }],
    ["a rectangle far off the page", { rects: [[1e9, 2, 3, 4]] }],
    ["text past the limit", { text: "a".repeat(MARK_LIMITS.highlightText + 1) }],
    ["text with a control character", { text: "a\u0007b" }],
    ["text with half a character", { text: "a\uD83D" }],
    ["text that isn't a string", { text: null }],
  ])("refuses %s", (_name, over) => expect(parseMark({ ...highlight, ...over })).toBeUndefined());
});

describe("isStroke", () => {
  it("knows strokes by their kind's name, so a kind added later isn't taken for one", () => {
    expect(isStroke(stroke())).toBe(true);
    expect(isStroke(stroke({ kind: "highlighter", colour: "yellow" }))).toBe(true);
    expect(isStroke({ id: "n", page: 1, kind: "note", x: 0, y: 0, text: "t" })).toBe(false);
    expect(isStroke({ id: "h", page: 1, kind: "text-highlight", colour: "yellow", rects: [[0, 0, 1, 1]], text: "t" })).toBe(false);
  });
});

describe("parseMarksChange", () => {
  it("keeps a valid change", () => {
    expect(parseMarksChange({ add: [stroke()], remove: ["s2"] })).toEqual({ add: [stroke()], remove: ["s2"] });
  });

  it("refuses the whole change when one mark is bad", () => {
    expect(parseMarksChange({ add: [stroke(), { ...stroke(), kind: "x" }], remove: [] })).toBeUndefined();
    expect(parseMarksChange({ add: [], remove: [42] })).toBeUndefined();
    expect(parseMarksChange({ add: [] })).toBeUndefined();
  });
});

describe("PendingMarks", () => {
  it("sends only a remove for a stroke drawn and undone before a save", () => {
    const p = new PendingMarks();
    p.add(stroke());
    p.remove("s1");
    expect(p.take()).toEqual({ add: [], remove: ["s1"] });
    expect(p.size).toBe(0);
  });

  it("sends the mark again for an erase that was undone", () => {
    const p = new PendingMarks();
    p.remove("s1");
    p.add(stroke());
    expect(p.take()).toEqual({ add: [stroke()], remove: [] });
  });

  it("puts a failed save back under what changed since", () => {
    const p = new PendingMarks();
    p.add(stroke());
    const failed = p.take();
    p.remove("s1");
    p.add(stroke({ id: "s2" }));
    p.restore(failed);
    expect(p.take()).toEqual({ add: [stroke({ id: "s2" })], remove: ["s1"] });
  });
});

describe("toPagePoint", () => {
  const page = { width: 612, height: 792 };

  it("gives the same page point for the same spot at any zoom or screen size", () => {
    // the middle of the page, drawn 600 px wide, then 1224 px wide and scrolled
    expect(toPagePoint({ x: 300, y: 388 + 20 }, { left: 0, top: 20, width: 600, height: 776.47 }, page)).toEqual([306, expect.closeTo(396, 0)]);
    expect(toPagePoint({ x: 612 - 100, y: 792 - 300 }, { left: -100, top: -300, width: 1224, height: 1584 }, page)).toEqual([306, 396]);
  });
});

describe("touchesStroke", () => {
  it("touches along a segment, within the radius plus half the stroke", () => {
    expect(touchesStroke(stroke(), [30, 13.5], 2.5)).toBe(true);
    expect(touchesStroke(stroke(), [30, 14], 2.5)).toBe(false);
  });

  it("measures past the ends from the end points", () => {
    expect(touchesStroke(stroke(), [53, 10], 2.5)).toBe(true);
    expect(touchesStroke(stroke(), [60, 10], 2.5)).toBe(false);
  });

  it("handles a single-point stroke (a dot)", () => {
    expect(touchesStroke(stroke({ points: [[5, 5, 0.5]] }), [6, 6], 1)).toBe(true);
  });
});

describe("newMarkId", () => {
  it("makes valid ids that sort in the order they were made", () => {
    const a = newMarkId(1_700_000_000_000);
    const b = newMarkId(1_700_000_000_001);
    expect(a < b).toBe(true);
    expect(parseMark(stroke({ id: a }))).toBeDefined();
  });
});

describe("changeBytes", () => {
  it("counts bytes, not characters, so a note in any script stays within a byte limit", () => {
    const ascii = { add: [], remove: ["a"] };
    expect(changeBytes(ascii)).toBe(JSON.stringify(ascii).length);
    const note: Mark = { id: "n", page: 1, kind: "note", x: 0, y: 0, text: "字字" };
    expect(changeBytes({ add: [note], remove: [] })).toBe(JSON.stringify({ add: [note], remove: [] }).length + 4);
  });
});

describe("splitChange", () => {
  const big = (id: string) => stroke({ id, points: Array.from({ length: 300 }, (_, i) => [i, i, 0.5] as [number, number, number]) });

  it("keeps each part within the item and byte limits, losing and repeating nothing", () => {
    const change = { add: Array.from({ length: 30 }, (_, i) => big(`a${i}`)), remove: Array.from({ length: 700 }, (_, i) => `r${i}`) };
    const parts = splitChange(change, { items: 200, bytes: 20_000 });
    for (const p of parts) {
      expect(p.add.length + p.remove.length).toBeLessThanOrEqual(200);
      expect(changeBytes(p)).toBeLessThanOrEqual(20_000);
      expect(parseMarksChange(p)).toBeDefined();
    }
    expect(parts.flatMap((p) => p.remove)).toEqual(change.remove);
    expect(parts.flatMap((p) => p.add)).toEqual(change.add);
  });

  it("gives a mark bigger than the byte limit a part of its own", () => {
    const parts = splitChange({ add: [big("a"), stroke({ id: "b" })], remove: [] }, { items: 200, bytes: 1000 });
    expect(parts.map((p) => p.add.map((m) => m.id))).toEqual([["a"], ["b"]]);
  });

  it("gives no parts for an empty change", () => expect(splitChange({ add: [], remove: [] }, { items: 1, bytes: 1 })).toEqual([]));
});
