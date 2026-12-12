import { describe, expect, it } from "vitest";
import { RANK_CONFIG } from "@/config/industries";
import { todayItems } from "@/rank/today";
import type { Item } from "@/store/types";
import { countLine, emptyLine, formatDay, formatUpdated, parseIndustry, rowFacts, todayFilters } from "./today-view";

const now = new Date("2026-12-12T12:00:00Z");

const item = (id: string, cats: string[], o: number, judgedAt = "2026-12-12T06:00:00Z"): Item => ({
  paper: { id, title: id, authors: [], abstract: "x", categories: cats, publishedAt: "2026-12-11T00:00:00Z", updatedAt: "2026-12-11T00:00:00Z", absUrl: id, pdfUrl: null },
  judged: { opportunity: o, opportunityReason: "o", commercial: 3, commercialReason: "c", difficulty: 3, difficultyReason: "d", barriers: 3, barriersReason: "b" },
  citationCount: null,
  repos: [],
  judgedAt,
});

describe("parseIndustry", () => {
  it("takes a known industry and nothing else", () => {
    expect(parseIndustry("security")).toBe("security");
    expect(parseIndustry("robotics")).toBeUndefined();
    expect(parseIndustry(["security"])).toBeUndefined();
    expect(parseIndustry(undefined)).toBeUndefined();
  });
});

describe("todayFilters", () => {
  it("presses All when no industry is chosen", () => {
    const f = todayFilters(undefined);
    expect(f.map((x) => x.label)).toEqual(["All", "AI tools", "Developer tools", "Security", "Fintech"]);
    expect(f.filter((x) => x.pressed).map((x) => x.label)).toEqual(["All"]);
    expect(f[3]).toEqual({ label: "Security", pressed: false, value: "security" });
  });

  it("presses the chosen industry, and pressing it again goes back to All", () => {
    const f = todayFilters("security");
    expect(f.filter((x) => x.pressed).map((x) => x.label)).toEqual(["Security"]);
    expect(f[3]!.value).toBeUndefined();
    expect(f[0]!.value).toBeUndefined();
    expect(f[1]!.value).toBe("ai-tools");
  });
});

describe("rowFacts", () => {
  it("names every industry the paper belongs to", () => {
    const [r] = todayItems([item("a", ["cs.CR", "cs.SE"], 4)], now).items;
    expect(rowFacts(r!).industry).toBe("Developer tools · Security");
  });

  it("gives dots that follow the list's order, personal boost included", () => {
    const items = [item("low", ["cs.CR"], 2), item("high", ["cs.CR"], 5)];
    // the boost lifts the low paper to the top; its dots must not be fewer than the paper below it
    const { items: ranked } = todayItems(items, now, { boost: new Map([["low", 12]]) });
    expect(ranked.map((i) => i.paper.id)).toEqual(["low", "high"]);
    const dots = ranked.map((i) => rowFacts(i, RANK_CONFIG.weights).dots);
    expect(dots[0]).toBeGreaterThanOrEqual(dots[1]!);
    expect(rowFacts(ranked[0]!).dotsLabel).toBe(`Overall score ${dots[0]} out of 5`);
  });
});

describe("countLine and emptyLine", () => {
  it("counts what is new since the last visit", () => {
    expect(countLine(7, false)).toBe("7 new papers since your last visit, best first");
    expect(countLine(1, false)).toBe("1 new paper since your last visit, best first");
  });

  it("says a first visit shows the past 7 days", () => {
    expect(countLine(12, true)).toBe("12 papers from the past 7 days, best first");
  });

  it("says when nothing is new, naming the industry filter", () => {
    expect(emptyLine(false, undefined)).toBe("Nothing new since your last visit");
    expect(emptyLine(false, "fintech")).toBe("Nothing new in Fintech since your last visit");
    expect(emptyLine(true, undefined)).toBe("Nothing from the past 7 days");
  });
});

describe("formatDay and formatUpdated", () => {
  it("names the day", () => {
    expect(formatDay(now, "UTC")).toBe("Saturday 12 December");
  });

  it("says today, yesterday or the date, with the time", () => {
    expect(formatUpdated("2026-12-12T06:31:00Z", now, "UTC")).toBe("Updated today at 06:31");
    expect(formatUpdated("2026-12-11T22:05:00Z", now, "UTC")).toBe("Updated yesterday at 22:05");
    expect(formatUpdated("2026-12-09T06:31:00Z", now, "UTC")).toBe("Updated 9 December at 06:31");
  });

  it("uses the reader's time zone for the day", () => {
    // 23:30 UTC on the 11th is already the 12th in Berlin
    expect(formatUpdated("2026-12-11T23:30:00Z", now, "Europe/Berlin")).toBe("Updated today at 00:30");
  });
});
