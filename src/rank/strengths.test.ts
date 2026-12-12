import { describe, expect, it } from "vitest";
import { strengths } from "./strengths";

const judged = {
  opportunity: 4, opportunityReason: "why opportunity", commercial: 5, commercialReason: "why commercial",
  difficulty: 1, difficultyReason: "why difficulty", barriers: 5, barriersReason: "why barriers",
};

describe("strengths", () => {
  it("turns difficulty and barriers around, so more is always better, and keeps the judge's score beside its reason", () => {
    expect(strengths(judged)).toEqual([
      { key: "opportunity", label: "Opportunity", value: 4, reason: "why opportunity" },
      { key: "commercial", label: "Commercial", value: 5, reason: "why commercial" },
      { key: "ease", label: "Easy to build", value: 5, reason: "why difficulty", turnedFrom: { name: "difficulty", value: 1 } },
      { key: "lowBarriers", label: "Low barriers", value: 1, reason: "why barriers", turnedFrom: { name: "barriers", value: 5 } },
    ]);
  });

  it("stays from 1 to 5 for every score", () => {
    const turned = [1, 2, 3, 4, 5].map((n) => strengths({ ...judged, difficulty: n, barriers: n }).slice(2).map((s) => s.value));
    expect(turned).toEqual([[5, 5], [4, 4], [3, 3], [2, 2], [1, 1]]);
  });
});
