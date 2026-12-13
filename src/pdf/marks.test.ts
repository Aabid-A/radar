import { describe, expect, it } from "vitest";
import { newMarkId, parseMark, parseMarksChange, PendingMarks, toPagePoint, touchesStroke, type Mark } from "./marks";

const stroke = (over: Partial<Mark> = {}): Mark => ({ id: "s1", page: 1, kind: "pen", colour: "ink", size: 2, points: [[10, 10, 0.5], [50, 10, 0.6]], ...over });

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
