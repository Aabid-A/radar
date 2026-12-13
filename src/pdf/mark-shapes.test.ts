import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HIGHLIGHT_OPACITY, highlightOutline, MARK_HEX, NOTE_HEX, roundedRectPath, strokeOutline } from "./mark-shapes";

const widthAt = (d: string) => {
  const ys = [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => Number(m[2]));
  return Math.max(...ys) - Math.min(...ys);
};
const line = (pressure: number): [number, number, number][] => Array.from({ length: 20 }, (_, i) => [i * 5, 100, pressure]);

describe("strokeOutline", () => {
  it("draws a closed path in page coordinates", () => {
    const d = strokeOutline("pen", 3, line(0.5));
    expect(d).toMatch(/^M[\d.]+,[\d.]+Q.*Z$/);
  });

  it("makes the pen thicker under more pressure", () => {
    expect(widthAt(strokeOutline("pen", 3, line(0.9)))).toBeGreaterThan(widthAt(strokeOutline("pen", 3, line(0.1))) * 2);
  });

  it("keeps the highlighter one width whatever the pressure", () => {
    expect(widthAt(strokeOutline("highlighter", 12, line(0.9)))).toBeCloseTo(widthAt(strokeOutline("highlighter", 12, line(0.1))), 0);
  });

  it("draws a dot for a single tap", () => {
    expect(strokeOutline("pen", 3, [[10, 10, 0.5]])).not.toBe("");
  });
});

describe("the export's colours", () => {
  const tokens = readFileSync(join(__dirname, "../app/tokens.css"), "utf8");
  const token = (name: string) => new RegExp(`--${name}:\\s*([^;]+);`).exec(tokens)?.[1]?.trim();

  it("are the reader's mark colours from tokens.css", () => {
    for (const [name, hex] of Object.entries(MARK_HEX)) expect(token(`mark-${name}`), name).toBe(hex);
  });

  it("colour a note as the reader's marker", () => {
    expect(token("note-marker")).toBe(NOTE_HEX);
  });

  it("see through highlights as much as the reader does", () => {
    expect(Number(token("highlight-opacity"))).toBe(HIGHLIGHT_OPACITY);
  });
});

describe("roundedRectPath", () => {
  it("rounds the corners by at most half the rectangle's side", () => {
    expect(roundedRectPath([10, 20, 30, 2])).toBe("M11,20H39Q40,20 40,21V21Q40,22 39,22H11Q10,22 10,21V21Q10,20 11,20Z");
  });
});

describe("highlightOutline", () => {
  const loops = (d: string) => d.match(/M/g)?.length ?? 0;
  const points = (d: string) => [...d.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);

  it("draws one outline round a highlight over several lines, not a box per line", () => {
    // a highlight from the middle of one line to the middle of the next, and a third line below
    const d = highlightOutline([[40, 60, 100, 12], [20, 76, 120, 12], [20, 92, 60, 12]]);
    expect(loops(d)).toBe(1);
    expect(d).toMatch(/Z$/);
    // round the outside of the lines, a little clear of them
    const xs = points(d).map((p) => p[0]!);
    const ys = points(d).map((p) => p[1]!);
    expect(Math.min(...xs)).toBeLessThan(20);
    expect(Math.max(...xs)).toBeGreaterThan(140);
    expect(Math.min(...ys)).toBeLessThan(60);
    expect(Math.max(...ys)).toBeGreaterThan(104);
    // it follows the lines' shape: the corner left of where the first line starts is outside it
    expect(points(d).some(([x, y]) => x! > 30 && x! < 40 && y! < 70)).toBe(true);
  });

  it("joins lines across a paragraph's break", () => {
    expect(loops(highlightOutline([[40, 60, 100, 12], [20, 90, 120, 12]]))).toBe(1);
  });

  it("draws one box round a one-line highlight", () => {
    const d = highlightOutline([[10, 10, 50, 10]]);
    expect(loops(d)).toBe(1);
    expect(points(d)).toHaveLength(4);
  });

  it("keeps lines in two far-apart columns as two outlines", () => {
    expect(loops(highlightOutline([[20, 100, 200, 12], [320, 400, 200, 12]]))).toBe(2);
  });

  it("draws nothing for no lines", () => {
    expect(highlightOutline([])).toBe("");
  });
});
