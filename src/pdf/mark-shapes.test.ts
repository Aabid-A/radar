import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { HIGHLIGHT_OPACITY, MARK_HEX, NOTE_HEX, roundedRectPath, strokeOutline } from "./mark-shapes";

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
