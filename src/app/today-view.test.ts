import { describe, expect, it } from "vitest";
import { RANK_CONFIG } from "@/config/industries";
import { personalBoost } from "@/rank/similar";
import { todayItems } from "@/rank/today";
import { readerWeights } from "@/rank/top";
import type { Item } from "@/store/types";
import { beforeHiding, countLine, emptyLine, formatDay, hiddenThisVisit, parseIndustry, rowFacts, todayFilters, todayList } from "./today-view";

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
  it.each([
    // papers judged, rows showing one, the line on a later visit, the line on a first visit
    [1, 1, "1 paper judged since your last visit, best first", "1 paper judged in the past 7 days, best first"],
    [7, 7, "7 papers judged since your last visit, best first", "7 papers judged in the past 7 days, best first"],
    [10, 10, "10 papers judged since your last visit, best first", "10 papers judged in the past 7 days, best first"],
    [11, 10, "Top 10 of 11 papers judged since your last visit", "Top 10 of 11 papers judged in the past 7 days"],
    [400, 10, "Top 10 of 400 papers judged since your last visit", "Top 10 of 400 papers judged in the past 7 days"],
  ])("says how many of %i judged papers show", (newCount, shown, later, first) => {
    expect(countLine({ newCount, shown }, false)).toBe(later);
    expect(countLine({ newCount, shown }, true)).toBe(first);
  });

  it("leaves papers hidden during this visit out of both numbers", () => {
    const items = Array.from({ length: 14 }, (_, n) => item(`p${n}`, ["cs.CR"], 3));
    const line = (hide: number) => {
      const hidden = new Set(todayList(items, now, {}, new Set()).rows.slice(0, hide).map((r) => r.item.paper.id));
      return countLine(todayList(items, now, { hidden }, hidden), true);
    };
    expect(line(0)).toBe("Top 10 of 14 papers judged in the past 7 days");
    expect(line(2)).toBe("Top 8 of 12 papers judged in the past 7 days");
    // the whole list hidden, with more than ten left
    const many = [...items, ...Array.from({ length: 10 }, (_, n) => item(`q${n}`, ["cs.CR"], 2))];
    const all = new Set(todayList(many, now, {}, new Set()).rows.map((r) => r.item.paper.id));
    expect(countLine(todayList(many, now, { hidden: all }, all), true)).toBe("14 papers judged in the past 7 days, best first");
  });

  it.each([
    // papers judged, rows hidden during this visit, the line
    [12, 2, "Top 8 of 10 papers judged in the past 7 days"],
    [11, 2, "Top 8 of 9 papers judged in the past 7 days"],
    [7, 2, "5 papers judged in the past 7 days, best first"],
  ])("with %i judged and %i hidden during this visit, says how many of the rest show", (judged, hide, line) => {
    const items = Array.from({ length: judged }, (_, n) => item(`p${n}`, ["cs.CR"], 3));
    const hidden = new Set(todayList(items, now, {}, new Set()).rows.slice(0, hide).map((r) => r.item.paper.id));
    expect(countLine(todayList(items, now, { hidden }, hidden), true)).toBe(line);
  });

  it("counts only the chosen industry", () => {
    const items = [...Array.from({ length: 11 }, (_, n) => item(`s${n}`, ["cs.CR"], 3)), item("f", ["q-fin.TR"], 3)];
    expect(countLine(todayList(items, now, { industry: "security" }, new Set()), true)).toBe("Top 10 of 11 papers judged in the past 7 days");
    expect(countLine(todayList(items, now, { industry: "fintech" }, new Set()), true)).toBe("1 paper judged in the past 7 days, best first");
  });

  it("says when nothing was judged, naming the industry filter", () => {
    expect(emptyLine(false, undefined)).toBe("Nothing judged since your last visit");
    expect(emptyLine(false, "fintech")).toBe("Nothing judged in Fintech since your last visit");
    expect(emptyLine(true, undefined)).toBe("Nothing judged in the past 7 days");
    expect(emptyLine(true, "fintech")).toBe("Nothing judged in Fintech in the past 7 days");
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

  it("ranks by the reader's stored mix, and the dots follow it", () => {
    const pick = (id: string, opportunity: number, commercial: number): Item => {
      const i = item(id, ["cs.CR"], opportunity);
      return { ...i, judged: { ...i.judged, commercial } };
    };
    const both = [pick("big-bet", 5, 1), pick("earner", 2, 5)];
    expect(ids(todayList(both, now, {}, new Set()))).toEqual(["big-bet", "earner"]);
    const mix = { x: 100, y: 0 }; // the commercial corner
    const r = todayList(both, now, { mix }, new Set());
    expect(ids(r)).toEqual(["earner", "big-bet"]);
    const dots = r.rows.map((x) => rowFacts(x.item, readerWeights(mix)).dots);
    expect(dots).toEqual([...dots].sort((a, b) => b - a));
  });

  it("stops at the size, hidden rows included", () => {
    expect(ids(todayList(items, now, { hidden: new Set(["a"]) }, new Set(["a"]), 2))).toEqual(["a(undo)", "b"]);
  });
});

describe("Not for me across visits", () => {
  // the previous Today visit was last seen at M; P was hidden after M; S is a new paper much like P, U an unrelated one
  const M = "2026-12-11T09:00:00Z";
  const visit = { seenBefore: "2026-12-11T08:00:00Z", lastSeen: M };
  const later = new Date("2026-12-12T12:00:00Z"); // the previous visit has ended, so the cutoff is M
  const text = (id: string, words: string, o: number, judgedAt: string): Item => {
    const i = item(id, ["cs.CR"], o, judgedAt);
    return { ...i, paper: { ...i.paper, title: words, abstract: words } };
  };
  const P = text("P", "prompt injection probes for browser agents on real web pages", 5, "2026-12-11T07:00:00Z");
  const S = text("S", "prompt injection probes for browser agents on crawled web pages", 4, "2026-12-12T06:00:00Z");
  const U = text("U", "wash trading detection on small crypto exchanges", 3, "2026-12-12T06:00:00Z");

  /** Today as the page builds it, for an anonymous reader whose thumbs-down on P is in `freshDown` or not. */
  function today(now: Date, v: typeof visit | undefined, hiddenSinceCutoff: string[], freshDown: string[]) {
    const items = [P, S, U].filter((i) => i.judgedAt! > (v ? v.lastSeen : "0"));
    const hiddenNow = hiddenThisVisit(hiddenSinceCutoff, items);
    const { taste, feedback } = beforeHiding({ liked: [], disliked: [P.paper] }, new Map(), hiddenNow, new Set(freshDown), false);
    const boost = personalBoost(items.map((i) => i.paper), taste);
    return todayList(items, now, { visit: v, feedback, boost, hidden: new Set(["P"]) }, hiddenNow);
  }
  const ids = (r: ReturnType<typeof todayList>) => r.rows.map((x) => `${x.item.paper.id}${x.undo ? "(undo)" : ""}`);

  it("(a) counts the dislike of a paper hidden after the last view on the next visit, so a similar paper drops", () => {
    // P was shown in the previous visit, so it isn't new now: no Undo row, and its dislike counts at once
    const r = today(later, visit, ["P"], ["P"]);
    expect(ids(r)).toEqual(["U", "S"]);
    const dots = r.rows.map((x) => rowFacts(x.item).dots);
    expect(dots[0]).toBeGreaterThanOrEqual(dots[1]!);
  });

  it("(b) keeps a paper hidden in this visit in its slot, ranked as before the press", () => {
    // first visit: everything from the past 7 days is new, P included; P was hidden a moment ago
    const r = today(later, undefined, ["P"], ["P"]);
    expect(ids(r)).toEqual(["P(undo)", "S", "U"]);
  });

  it("(c) never drops an older thumbs-down", () => {
    // P is hidden in this visit, but the reader had given it a thumbs-down before the cutoff
    const r = today(later, undefined, ["P"], []);
    // the dislike still counts: S drops below U, and P keeps the slot its old thumbs-down gave it
    expect(ids(r)).toEqual(["P(undo)", "U", "S"]);
    const { feedback, taste } = beforeHiding({ liked: [], disliked: [P.paper] }, new Map([["P", -1]]), new Set(["P"]), new Set(), true);
    expect(feedback.get("P")).toBe(-1);
    expect(taste.disliked.map((p) => p.id)).toEqual(["P"]);
  });

  it("gives back one thumb only for a signed-in reader's fresh thumbs-down", () => {
    const totals = new Map([["P", -1]]);
    expect(beforeHiding({ liked: [], disliked: [] }, totals, new Set(["P"]), new Set(["P"]), true).feedback.get("P")).toBe(0);
    expect(beforeHiding({ liked: [], disliked: [] }, totals, new Set(["P"]), new Set(["P"]), false).feedback.get("P")).toBe(-1);
  });
});
