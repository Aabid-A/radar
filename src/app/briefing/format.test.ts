import { describe, expect, it } from "vitest";
import { RANK_CONFIG } from "@/config/industries";
import { mixToWeights, nameMix, presetPoints } from "@/rank/mix";
import { authorLine, formatPublished, formatWeek } from "./format";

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
