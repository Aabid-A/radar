import { describe, expect, it } from "vitest";
import { highlightOutline } from "./highlight-outline";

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
