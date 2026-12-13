import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Judged, RankedItem } from "@/store/types";

vi.mock("@/app/feedback/actions", () => ({ react: "/", save: "/", notForMe: "/", undoNotForMe: "/" }));
const { ScoreDots } = await import("./Scores");
const { ItemCard } = await import("./ItemCard");

const onTen: Judged = {
  scale: 10, opportunity: 7, opportunityReason: "o", commercial: 3, commercialReason: "c", difficulty: 2, difficultyReason: "d", barriers: 1, barriersReason: "b",
};
const onFive: Judged = { ...onTen, scale: 5, opportunity: 4 };
const dots = (j: Judged) => renderToStaticMarkup(createElement(ScoreDots, { judged: j, axis: "opportunity" }));

describe("the hosted score dots", () => {
  it("show a dot per point of the paper's scale, filled up to the score, with the score and scale in words", () => {
    expect(dots(onTen).match(/class="dot"/g)).toHaveLength(10);
    expect(dots(onTen).match(/data-filled="true"/g)).toHaveLength(7);
    expect(dots(onTen)).toContain("7 of 10");
    expect(dots(onFive).match(/class="dot"/g)).toHaveLength(5);
    expect(dots(onFive).match(/data-filled="true"/g)).toHaveLength(4);
    expect(dots(onFive)).toContain("4 of 5");
  });

  it("give each card's scores out of its own scale", () => {
    const card = (judged: Judged) => {
      const item: RankedItem = {
        paper: { id: "2612.1", title: "A paper", authors: [], abstract: "x", categories: [], publishedAt: "2026-12-11T00:00:00Z", updatedAt: "2026-12-11T00:00:00Z", absUrl: "x", pdfUrl: null },
        judged, citationCount: null, repos: [], rank: 1, combined: 0,
      };
      return renderToStaticMarkup(createElement(ItemCard, { item, given: new Set<string>() })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    };
    expect(card(onTen)).toContain("Opportunity 7 of 10");
    expect(card(onFive)).toContain("Opportunity 4 of 5");
    expect(card(onFive)).not.toContain("of 10");
  });
});
