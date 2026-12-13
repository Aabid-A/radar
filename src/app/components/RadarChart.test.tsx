import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { onRankScale, rankScore } from "@/rank/scale";
import { strengths } from "@/rank/strengths";
import type { Judged, RankedItem } from "@/store/types";

vi.mock("@/app/feedback/actions", () => ({ react: "/", save: "/", notForMe: "/", undoNotForMe: "/" }));
const { corners, RadarChart, RadarMark } = await import("./RadarChart");
const { ItemRow } = await import("./ItemCard");

const judged: Judged = {
  scale: 10,
  opportunity: 8, opportunityReason: "why opportunity", commercial: 10, commercialReason: "why commercial",
  difficulty: 5, difficultyReason: "why difficulty", barriers: 7, barriersReason: "why barriers",
};
/** The same paper as judged on 1-5 before ADR 0013: each point is the same share of its scale. */
const onFive: Judged = { ...judged, scale: 5, opportunity: 4, commercial: 5, difficulty: 3, barriers: 4 };
const shape = (html: string) => /class="radar-shape" points="([^"]+)"/.exec(html)?.[1];

describe("the radar chart's shape", () => {
  it("puts opportunity at the top, then clockwise, each as far out as its value", () => {
    expect(corners([0, 0], 10, [4, 5, 3, 2])).toEqual([[0, -40], [50, 0], [0, 30], [-20, 0]]);
  });

  it("draws each point as a share of the paper's scale: easy to build is 11 minus difficulty 5, low barriers 11 minus 7", () => {
    expect(shape(renderToStaticMarkup(createElement(RadarMark, { strengths: strengths(judged) })))).toBe("40,11.2 76,40 40,61.6 25.6,40");
    expect(shape(renderToStaticMarkup(createElement(RadarChart, { strengths: strengths(judged) })))).toBe("200,80 300,160 200,220 160,160");
  });

  it("draws a paper still on 1-5 where ranking puts it: 1-5 moved onto 1-10 with 1 staying 1, so 4 of 5 sits at 7.75 of 10", () => {
    const asRanked = strengths(onFive).map((s) => ({ ...s, value: onRankScale(s.value, s.max), max: 10 as const }));
    for (const chart of [RadarMark, RadarChart])
      expect(shape(renderToStaticMarkup(createElement(chart, { strengths: strengths(onFive) })))).toBe(shape(renderToStaticMarkup(createElement(chart, { strengths: asRanked }))));
  });

  it("never draws two papers the same when they rank apart: 3 of 5 (5.5) and 6 of 10 differ", () => {
    const three = { ...onFive, opportunity: 3 };
    const six = { ...judged, opportunity: 6 };
    const top = (j: Judged) => shape(renderToStaticMarkup(createElement(RadarMark, { strengths: strengths(j) })))!.split(" ")[0];
    expect(rankScore(three, "opportunity")).not.toBe(rankScore(six, "opportunity"));
    expect(top(three)).not.toBe(top(six));
  });

  it("reaches the outer ring for a paper that is best at everything, on either scale", () => {
    for (const best of [{ ...judged, opportunity: 10, difficulty: 1, barriers: 1 }, { ...onFive, opportunity: 5, difficulty: 1, barriers: 1 }]) {
      const html = renderToStaticMarkup(createElement(RadarMark, { strengths: strengths(best) }));
      expect(shape(html)).toBe(/class="radar-edge" points="([^"]+)"/.exec(html)?.[1]);
    }
  });

  it("labels each value with its own scale, never a 1-5 score as out of 10", () => {
    const text = (j: Judged) => renderToStaticMarkup(createElement(RadarChart, { strengths: strengths(j) })).replace(/<[^>]+>/g, " ");
    expect(text(judged)).toContain("Opportunity 8 of 10");
    expect(text(onFive)).toContain("Opportunity 4 of 5");
    expect(text(onFive)).not.toContain("of 10");
    expect(renderToStaticMarkup(createElement(RadarChart, { strengths: strengths(onFive) }))).toContain('aria-label="Opportunity 4, Commercial 5, Easy to build 3, Low barriers 2, each out of 5"');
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
    expect(button).toContain('aria-label="Score 71 out of 100. Opportunity 8, Commercial 10, Easy to build 6, Low barriers 4, each out of 10. Chart and reasons for A paper"');
    const panel = /aria-controls="([^"]+)"/.exec(button)![1];
    expect(row(false)).toMatch(new RegExp(`<div id="${panel}" class="row-chart" hidden="">`));
  });

  it("holds the four reasons, with the judge's own score where the point is turned around", () => {
    const text = row(false).replace(/<[^>]+>/g, "");
    for (const part of ["Opportunity 8 of 10why opportunity", "Commercial 10 of 10why commercial", "Easy to build 6 of 10 (difficulty 5 of 10)why difficulty", "Low barriers 4 of 10 (barriers 7 of 10)why barriers"])
      expect(text).toContain(part);
  });

  it("is not there for a paper just marked Not for me, which keeps its title and Undo", () => {
    expect(row(true)).not.toMatch(/svg|row-mark|71/);
    expect(row(true)).toContain("A paper");
    expect(row(true)).toContain("Undo");
  });
});
