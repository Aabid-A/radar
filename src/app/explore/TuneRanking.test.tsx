import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { RANK_CONFIG } from "@/config/industries";
import type { Item } from "@/store/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: () => {} }) }));
vi.mock("@/app/feedback/actions", () => ({ saveMix: async () => {} }));
const { TuneRanking } = await import("./TuneRanking");

const item = (id: string, o: number): Item => ({
  paper: { id, title: `Paper ${id}`, authors: [], abstract: "", categories: [], publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: id, pdfUrl: null },
  judged: { scale: 10, opportunity: o, opportunityReason: "", commercial: 5, commercialReason: "", difficulty: 5, difficultyReason: "", barriers: 5, barriersReason: "" },
  citationCount: null,
  repos: [],
});
const pool = [item("top", 9), item("next", 6)];
const panel = (searching: boolean, firstId = "found") =>
  renderToStaticMarkup(createElement(TuneRanking, { pool, defaults: RANK_CONFIG.weights, storedMix: null, firstId, first: "The closest match", searching }));
const art = (html: string) => /<svg class="mix-map-art".*?<\/svg>/.exec(html)?.[0];

describe("Tune ranking", () => {
  it("names the list's first paper on the top list", () => {
    expect(panel(false)).toContain("Ranked first here: <strong>The closest match</strong>");
  });

  it("names no first paper during a search, where closeness orders the list and the mix only breaks ties", () => {
    const html = panel(true);
    expect(html).not.toContain("Ranked first here");
    expect(html).not.toContain("Ranked first:");
    expect(html).toContain("In a search, the closest matches come first; your mix only orders papers that match equally.");
  });

  it("names no paper on the map during a search", () => {
    expect(panel(false)).toContain('class="mix-place"');
    expect(panel(true)).not.toContain('class="mix-place"');
  });

  it("draws the map's regions and tones during a search exactly as on the top list, the leader's region lit", () => {
    // on the top list the list's first paper is the map's leader, "top"
    const top = art(panel(false, "top"));
    expect(top).toContain("data-here");
    expect(art(panel(true))).toBe(top);
  });
});
