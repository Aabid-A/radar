import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { strengths } from "@/rank/strengths";
import type { RankedItem } from "@/store/types";

vi.mock("@/app/feedback/actions", () => ({ react: "/", save: "/", notForMe: "/", undoNotForMe: "/" }));
const { corners, RadarChart, RadarMark } = await import("./RadarChart");
const { ItemRow } = await import("./ItemCard");

const judged = {
  opportunity: 4, opportunityReason: "why opportunity", commercial: 5, commercialReason: "why commercial",
  difficulty: 3, difficultyReason: "why difficulty", barriers: 4, barriersReason: "why barriers",
};
const shape = (html: string) => /class="radar-shape" points="([^"]+)"/.exec(html)?.[1];

describe("the radar chart's shape", () => {
  it("puts opportunity at the top, then clockwise, each as far out as its value", () => {
    expect(corners([0, 0], 10, [4, 5, 3, 2])).toEqual([[0, -40], [50, 0], [0, 30], [-20, 0]]);
  });

  it("draws the turned-around scores: difficulty 3 is 3 out, barriers 4 is 2 out", () => {
    expect(shape(renderToStaticMarkup(createElement(RadarMark, { strengths: strengths(judged) })))).toBe("40,11.2 76,40 40,61.6 25.6,40");
    expect(shape(renderToStaticMarkup(createElement(RadarChart, { strengths: strengths(judged) })))).toBe("200,80 300,160 200,220 160,160");
  });

  it("reaches the outer ring for a paper that is best at everything", () => {
    const best = renderToStaticMarkup(createElement(RadarMark, { strengths: strengths({ ...judged, opportunity: 5, difficulty: 1, barriers: 1 }) }));
    expect(shape(best)).toBe(/class="radar-edge" points="([^"]+)"/.exec(best)?.[1]);
  });
});

describe("a row's chart", () => {
  const item: RankedItem = {
    paper: { id: "2612.1", title: "A paper", authors: [], abstract: "x", categories: [], publishedAt: "2026-12-11T00:00:00Z", updatedAt: "2026-12-11T00:00:00Z", absUrl: "x", pdfUrl: null },
    judged, citationCount: null, repos: [], rank: 1, combined: 0,
  };
  const row = (hidden: boolean) => renderToStaticMarkup(createElement(ItemRow, { item, saved: false, hidden, industry: "Security", score: 71 }));

  it("is a closed button that says the score and all four values", () => {
    const button = /<button type="button"[^>]*>/.exec(row(false))![0];
    expect(button).toContain('aria-expanded="false"');
    expect(button).toContain('aria-label="Score 71 out of 100. Opportunity 4, Commercial 5, Easy to build 3, Low barriers 2, each out of 5. Chart and reasons for A paper"');
    const panel = /aria-controls="([^"]+)"/.exec(button)![1];
    expect(row(false)).toMatch(new RegExp(`<div id="${panel}" class="row-chart" hidden="">`));
  });

  it("holds the four reasons, with the judge's own score where the point is turned around", () => {
    const text = row(false).replace(/<[^>]+>/g, "");
    for (const part of ["Opportunity 4 of 5why opportunity", "Commercial 5 of 5why commercial", "Easy to build 3 of 5 (difficulty 3 of 5)why difficulty", "Low barriers 2 of 5 (barriers 4 of 5)why barriers"])
      expect(text).toContain(part);
  });

  it("is not there for a paper just marked Not for me, which keeps its title and Undo", () => {
    expect(row(true)).not.toMatch(/svg|row-mark|71/);
    expect(row(true)).toContain("A paper");
    expect(row(true)).toContain("Undo");
  });
});
