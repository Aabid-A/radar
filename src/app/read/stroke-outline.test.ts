import { describe, expect, it } from "vitest";
import { strokeOutline } from "./stroke-outline";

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
