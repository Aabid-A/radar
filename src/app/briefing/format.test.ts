import { describe, expect, it } from "vitest";
import { RANK_CONFIG } from "@/config/industries";
import { mixToWeights, nameMix, presetPoints } from "@/rank/mix";
import { applyView, DEFAULT_VIEW } from "@/rank/view";
import { authorLine, briefingScale, formatPublished, formatWeek, limitChoices } from "./format";

describe("authorLine", () => {
  it("shows one or two authors in full", () => {
    expect(authorLine(["Ada"])).toBe("Ada");
    expect(authorLine(["Ada", "Bo"])).toBe("Ada, Bo");
  });
  it("shortens more than two to the first author and et al.", () => {
    expect(authorLine(["Ada", "Bo", "Cy"])).toBe("Ada et al.");
  });
  it("handles no authors", () => {
    expect(authorLine([])).toBe("");
  });
});

describe("formatWeek", () => {
  it("writes a week as people say it, whatever the local time zone", () => {
    expect(formatWeek("2026-12-07")).toBe("7 Dec 2026");
    expect(formatWeek("2027-01-04")).toBe("4 Jan 2027");
  });
});

describe("nameMix", () => {
  const presets = presetPoints(RANK_CONFIG.weights);
  it("names a preset, and describes any other point", () => {
    expect(nameMix(presets[0]!.mix, presets, RANK_CONFIG.weights)).toBe("Official mix");
    const corner = { x: 100, y: 0 };
    expect(nameMix(corner, presets, mixToWeights(corner, RANK_CONFIG.weights))).toMatch(/commercial/i);
  });
});

describe("formatPublished", () => {
  it("dates a paper by its UTC day", () => {
    expect(formatPublished("2026-12-08T23:30:00Z")).toBe("8 Dec 2026");
  });
});

describe("the briefing's limit choices", () => {
  const judged = (scale: 5 | 10, difficulty: number) => ({
    judged: { scale, opportunity: 1, opportunityReason: "", commercial: 1, commercialReason: "", difficulty, difficultyReason: "", barriers: 1, barriersReason: "" },
  });

  it("speaks the scale of the scores they filter", () => {
    expect(limitChoices(5).map((c) => c.label)).toEqual(["No limit", "4 of 5", "3 of 5", "2 of 5", "1 of 5"]);
    expect(limitChoices(10).map((c) => c.label)).toEqual(["No limit", "7 of 10", "5 of 10", "3 of 10", "1 of 10"]);
    // the values are the levels links and saved views already carry
    expect(limitChoices(10).map((c) => c.value)).toEqual([5, 4, 3, 2, 1]);
  });

  it("names on 1-10 exactly the highest score each limit keeps", () => {
    for (const { value, label } of limitChoices(10).slice(1)) {
      const kept = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((d) => applyView([judged(10, d)], { ...DEFAULT_VIEW, maxDifficulty: value }).length > 0);
      expect(`${Math.max(...kept)} of 10`).toBe(label);
    }
  });

  it("takes a briefing's scale from its papers: 1-10 once any paper is on it", () => {
    expect(briefingScale([judged(5, 1), judged(5, 2)])).toBe(5);
    expect(briefingScale([judged(10, 1), judged(10, 2)])).toBe(10);
    expect(briefingScale([judged(5, 1), judged(10, 2)])).toBe(10);
    expect(briefingScale([])).toBe(10);
  });
});
