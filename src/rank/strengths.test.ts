import { describe, expect, it } from "vitest";
import type { Judged } from "@/store/types";
import { strengths } from "./strengths";

const judged: Judged = {
  scale: 10,
  opportunity: 8, opportunityReason: "why opportunity", commercial: 10, commercialReason: "why commercial",
  difficulty: 1, difficultyReason: "why difficulty", barriers: 7, barriersReason: "why barriers",
};

describe("strengths", () => {
  it("turns difficulty and barriers around, so more is always better, and keeps the judge's score beside its reason", () => {
    expect(strengths(judged)).toEqual([
      { key: "opportunity", label: "Opportunity", value: 8, max: 10, reason: "why opportunity" },
      { key: "commercial", label: "Commercial", value: 10, max: 10, reason: "why commercial" },
      { key: "ease", label: "Easy to build", value: 10, max: 10, reason: "why difficulty", turnedFrom: { name: "difficulty", value: 1 } },
      { key: "lowBarriers", label: "Low barriers", value: 4, max: 10, reason: "why barriers", turnedFrom: { name: "barriers", value: 7 } },
    ]);
  });

  it("stays from 1 to 10 for every score: easy to build is 11 minus difficulty", () => {
    const turned = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => strengths({ ...judged, difficulty: n, barriers: n }).slice(2).map((s) => s.value));
    expect(turned).toEqual([[10, 10], [9, 9], [8, 8], [7, 7], [6, 6], [5, 5], [4, 4], [3, 3], [2, 2], [1, 1]]);
  });

  it("keeps a paper judged on 1-5 on its own scale until it is judged again: 6 minus the score, out of 5", () => {
    const old = strengths({ ...judged, scale: 5, opportunity: 4, commercial: 5, difficulty: 1, barriers: 5 });
    expect(old.map((s) => [s.value, s.max])).toEqual([[4, 5], [5, 5], [5, 5], [1, 5]]);
  });
});
