import { describe, expect, it } from "vitest";
import { RANK_CONFIG } from "@/config/industries";
import { todayItems } from "@/rank/today";
import type { Item } from "@/store/types";
import { beforeHiding, countLine, emptyLine, formatDay, parseIndustry, rowFacts, todayFilters, todayList } from "./today-view";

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

describe("formatDay", () => {
  it("names the day", () => {
    expect(formatDay(now, "UTC")).toBe("Saturday 12 December");
  });
});

describe("todayList", () => {
  const items = [item("a", ["cs.CR"], 5), item("b", ["cs.CR"], 4), item("c", ["cs.CR"], 3)];
  const ids = (r: ReturnType<typeof todayList>) => r.rows.map((x) => `${x.item.paper.id}${x.undo ? "(undo)" : ""}`);

  it("keeps a paper hidden during this visit in its slot, with Undo", () => {
    const r = todayList(items, now, { hidden: new Set(["b"]) }, new Set(["b"]));
    expect(ids(r)).toEqual(["a", "b(undo)", "c"]);
    expect(r.rows.map((x) => x.item.rank)).toEqual([1, 2, 3]);
    expect(r.newCount).toBe(2);
  });

  it("leaves out papers hidden before this visit", () => {
    const r = todayList(items, now, { hidden: new Set(["a", "b"]) }, new Set(["b"]));
    expect(ids(r)).toEqual(["b(undo)", "c"]);
    expect(r.newCount).toBe(1);
  });

  it("shows the paper as before once Undo has removed it from hidden", () => {
    expect(ids(todayList(items, now, { hidden: new Set() }, new Set()))).toEqual(["a", "b", "c"]);
  });

  it("stops at the size, hidden rows included", () => {
    expect(ids(todayList(items, now, { hidden: new Set(["a"]) }, new Set(["a"]), 2))).toEqual(["a(undo)", "b"]);
  });
});

describe("beforeHiding", () => {
  it("takes this visit's Not for me presses out of the reader's taste and the thumbs totals", () => {
    const paper = (id: string) => item(id, ["cs.CR"], 3).paper;
    const taste = { liked: [paper("l")], disliked: [paper("b"), paper("old")] };
    const r = beforeHiding(taste, new Map([["b", -1], ["old", -2], ["l", 1]]), new Set(["b"]));
    expect(r.taste.disliked.map((p) => p.id)).toEqual(["old"]);
    expect(r.taste.liked.map((p) => p.id)).toEqual(["l"]);
    expect([...r.feedback]).toEqual([["b", 0], ["old", -2], ["l", 1]]);
  });

  it("keeps a hidden row in the slot it had before Not for me", () => {
    const items = [item("a", ["cs.CR"], 5), item("b", ["cs.CR"], 4), item("c", ["cs.CR"], 4)];
    const hiddenNow = new Set(["b"]);
    // b was second; its thumbs-down alone would drop it below c
    const { feedback } = beforeHiding({ liked: [], disliked: [] }, new Map([["b", -1]]), hiddenNow);
    const r = todayList(items, now, { feedback, hidden: hiddenNow }, hiddenNow);
    expect(r.rows.map((x) => x.item.paper.id)).toEqual(["a", "b", "c"]);
  });
});
