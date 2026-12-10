import { describe, expect, it } from "vitest";
import { describeMix, formatMix, mixShares, mixToWeights, parseMix, presetPoints, snapMix, weightsToMix } from "./mix";
import { RANK_CONFIG } from "@/config/industries";
import { combinedScore } from "./rank";

const official = RANK_CONFIG.weights;

describe("mix weights", () => {
  it("puts all the weight on a corner's attribute", () => {
    expect(mixToWeights({ x: 0, y: 0 })).toEqual({ opportunity: 5, commercial: 0, difficulty: -0, barriers: -0 });
    expect(mixToWeights({ x: 100, y: 100 })).toMatchObject({ opportunity: 0, commercial: 0, barriers: -5 });
  });

  it("blends evenly at the centre", () => {
    expect(mixToWeights({ x: 50, y: 50 })).toEqual({ opportunity: 1.25, commercial: 1.25, difficulty: -1.25, barriers: -1.25 });
  });

  it("ranks easier papers higher toward the easy corner", () => {
    const easy = { opportunity: 3, commercial: 3, difficulty: 1, barriers: 3 } as never;
    const hard = { opportunity: 3, commercial: 3, difficulty: 5, barriers: 3 } as never;
    const w = mixToWeights({ x: 0, y: 100 });
    expect(combinedScore(easy, w)).toBeGreaterThan(combinedScore(hard, w));
  });

  it("places the official weights on the pad in the same proportions", () => {
    expect(weightsToMix(official)).toEqual({ x: 43, y: 29 });
  });
});

describe("mix shares", () => {
  it("always sums to 100", () => {
    for (const m of [{ x: 0, y: 0 }, { x: 33, y: 67 }, { x: 43, y: 29 }, { x: 1, y: 99 }, { x: 50, y: 50 }]) {
      const s = mixShares(m);
      expect(s.opportunity + s.commercial + s.ease + s.lowBarriers).toBe(100);
    }
  });

  it("names the mix by what dominates", () => {
    expect(describeMix(mixShares({ x: 5, y: 95 }))).toBe("Mostly easy to build");
    expect(describeMix(mixShares({ x: 50, y: 0 }))).toBe("Opportunity and commercial");
  });
});

describe("snapping and parsing", () => {
  const points = presetPoints(official).map((p) => p.mix);

  it("snaps onto a nearby preset and keeps the point on the pad", () => {
    expect(snapMix({ x: 52, y: 47 }, points)).toEqual({ x: 50, y: 50 });
    expect(snapMix({ x: 70, y: 70 }, points)).toEqual({ x: 70, y: 70 });
    expect(snapMix({ x: -20, y: 140 }, points)).toEqual({ x: 0, y: 100 });
  });

  it("round-trips through text and rejects anything else", () => {
    expect(parseMix(formatMix({ x: 7, y: 100 }))).toEqual({ x: 7, y: 100 });
    for (const bad of [null, "", "101,0", "1,2,3", "-1,5", "a,b", "50, 50"]) expect(parseMix(bad)).toBeUndefined();
  });
});
