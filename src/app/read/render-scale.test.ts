import { describe, expect, it } from "vitest";
import { nextZoom, renderScale, stepDensity } from "./render-scale";

const letter = { width: 612, height: 792 };

describe("renderScale", () => {
  it("renders one canvas pixel per screen pixel", () => {
    // an iPad page 788 CSS px wide on a 2x screen
    expect(renderScale(letter, 788, 2) * letter.width).toBeCloseTo(1576);
  });

  it("renders sharper when pinched in", () => {
    expect(renderScale(letter, 500, 4)).toBeCloseTo(2 * renderScale(letter, 500, 2));
  });

  it("stays under the canvas limit", () => {
    const s = renderScale(letter, 788, 8);
    expect(letter.width * s * letter.height * s).toBeCloseTo(10_000_000, -2);
  });
});

describe("stepDensity", () => {
  it("rounds to quarter steps, never below 1", () => {
    expect(stepDensity(2.1)).toBe(2);
    expect(stepDensity(2.9)).toBe(3);
    expect(stepDensity(0.5)).toBe(1);
  });
});

describe("nextZoom", () => {
  it("steps in and out, and stops at the ends", () => {
    expect(nextZoom(1, 1)).toBe(1.25);
    expect(nextZoom(1, -1)).toBe(0.75);
    expect(nextZoom(3, 1)).toBe(3);
    expect(nextZoom(0.5, -1)).toBe(0.5);
  });
});
