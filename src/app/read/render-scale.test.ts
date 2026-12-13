import { describe, expect, it } from "vitest";
import { detailArea, needsDetail, nextZoom, renderScale, stepDensity } from "./render-scale";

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

describe("sharp when zoomed in", () => {
  // an 820 px iPad at 300%: the page is 2364 CSS px wide on a 2x screen, 4728 screen pixels
  const cssWidth = 788 * 3;

  it("the whole-page canvas alone is soft there: it hits the cap", () => {
    expect(renderScale(letter, cssWidth, 2) * letter.width).toBeLessThan(2800);
    expect(needsDetail(letter, cssWidth, 2)).toBe(true);
    expect(needsDetail(letter, 788, 2)).toBe(false);
  });

  it("draws the part on screen at one canvas pixel per screen pixel, within the cap", () => {
    const page = { left: -500, top: -1200, width: cssWidth, height: (cssWidth * 792) / 612 };
    const visible = { left: 0, top: 0, width: 820, height: 1180 };
    const area = detailArea(page, visible, 2)!;
    expect(area.left).toBeLessThanOrEqual(500);
    expect(area.top).toBeLessThanOrEqual(1200);
    expect(area.left + area.width).toBeGreaterThanOrEqual(500 + 820);
    expect(area.top + area.height).toBeGreaterThanOrEqual(1200 + 1180);
    expect(area.width * 2 * area.height * 2).toBeLessThanOrEqual(10_000_000);
  });

  it("stays inside the page and gives nothing for a page off screen", () => {
    const visible = { left: 0, top: 0, width: 820, height: 1180 };
    expect(detailArea({ left: 0, top: 100, width: 600, height: 800 }, visible, 2)).toEqual({ left: 0, top: 0, width: 600, height: 800 });
    expect(detailArea({ left: 0, top: 5000, width: 600, height: 800 }, visible, 2)).toBeUndefined();
  });

  it("shrinks the margin, not the sharpness, when pinched in far", () => {
    // pinched in 4x on a 2x screen: the visible area is a quarter of the screen in CSS pixels
    const area = detailArea({ left: -2000, top: -2000, width: 9000, height: 12000 }, { left: 0, top: 0, width: 205, height: 295 }, 8)!;
    expect(area.width * 8 * area.height * 8).toBeLessThanOrEqual(10_000_000);
    expect(area.width).toBeGreaterThanOrEqual(205);
  });
});
