import { describe, expect, it } from "vitest";
import { RANK_CONFIG } from "@/config/industries";
import { todayItems } from "@/rank/today";
import { readerWeights } from "@/rank/top";
import type { Item } from "@/store/types";
import { beforeHiding, countLine, emptyLine, formatDay, hasCount, parseIndustry, rowDay, rowFacts, todayFilters, todayList } from "./today-view";

// the laptop's own clock, as the day of a judged paper is read
const now = new Date(2026, 11, 12, 12, 0);
const at = (day: number, h = 6, m = 31) => new Date(2026, 11, day, h, m).toISOString();

const item = (id: string, cats: string[], o: number, judgedAt = at(12)): Item => ({
  paper: { id, title: id, authors: [], abstract: "x", categories: cats, publishedAt: "2026-12-11T00:00:00Z", updatedAt: "2026-12-11T00:00:00Z", absUrl: id, pdfUrl: null },
  judged: { opportunity: o, opportunityReason: "o", commercial: 3, commercialReason: "c", difficulty: 3, difficultyReason: "d", barriers: 3, barriersReason: "b" , scale: 5 as const},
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
    const [r] = todayItems([item("a", ["cs.CR", "cs.SE"], 4)]).items;
    expect(rowFacts(r!).industry).toBe("Developer tools · Security");
  });

  it("gives a score that follows the list's order, personal boost included", () => {
    const items = [item("low", ["cs.CR"], 2), item("high", ["cs.CR"], 5)];
    // the boost lifts the low paper to the top; its score must not be lower than the paper below it
    const { items: ranked } = todayItems(items, { boost: new Map([["low", 27]]) });
    expect(ranked.map((i) => i.paper.id)).toEqual(["low", "high"]);
    const scores = ranked.map((i) => rowFacts(i, RANK_CONFIG.weights).score);
    // on the 1-10 range: (40.5 + 11.25) / 63 and (33.75 + 11.25) / 63, the same as (18 + 5) / 28 and (15 + 5) / 28 on 1-5
    expect(scores).toEqual([82, 71]);
  });
});

describe("countLine and emptyLine", () => {
  it.each([
    // papers judged, rows showing one, the day, the line
    [200, 10, "today", "Top 10 of 200 papers judged today"],
    [200, 10, "yesterday", "Top 10 of 200 papers judged yesterday"],
    [11, 10, "9 December", "Top 10 of 11 papers judged 9 December"],
    [10, 10, "today", "10 papers judged today, best first"],
    [7, 7, "today", "7 papers judged today, best first"],
    [1, 1, "9 December", "1 paper judged 9 December, best first"],
  ])("with %i papers judged and %i showing, names the day (%s)", (total, shown, day, line) => {
    expect(countLine({ total, shown }, day)).toBe(line);
  });

  /** The line for `items` with the first `hide` rows just hidden. */
  const lineHiding = (items: Item[], hide: number) => {
    const hidden = new Set(todayList(items, now, {}, new Set()).rows.slice(0, hide).map((r) => r.item.paper.id));
    const list = todayList(items, now, { hidden }, hidden);
    return countLine(list, list.day!);
  };

  it.each([
    // papers judged, rows just hidden, the line
    [14, 0, "Top 10 of 14 papers judged today"],
    [14, 2, "Top 8 of 12 papers judged today"],
    [12, 2, "Top 8 of 10 papers judged today"],
    [11, 2, "Top 8 of 9 papers judged today"],
    [7, 2, "5 papers judged today, best first"],
    [24, 10, "14 papers judged today, best first"], // every row hidden, more than ten left
  ])("with %i judged and %i just hidden, leaves the hidden ones out of both numbers", (judged, hide, line) => {
    expect(lineHiding(Array.from({ length: judged }, (_, n) => item(`p${n}`, ["cs.CR"], 3)), hide)).toBe(line);
  });

  it("counts only the chosen industry", () => {
    const items = [...Array.from({ length: 11 }, (_, n) => item(`s${n}`, ["cs.CR"], 3)), item("f", ["q-fin.TR"], 3)];
    const line = (industry: "security" | "fintech") => countLine(todayList(items, now, { industry }, new Set()), "today");
    expect(line("security")).toBe("Top 10 of 11 papers judged today");
    expect(line("fintech")).toBe("1 paper judged today, best first");
  });

  it("says when an industry had nothing judged that day or the days that could fill in", () => {
    const list = todayList([item("s", ["cs.CR"], 3), item("f", ["q-fin.TR"], 3, at(4))], now, { industry: "fintech" }, new Set());
    expect(list.rows).toEqual([]);
    expect(emptyLine(list, "fintech")).toBe("Nothing in Fintech judged today");
    expect(emptyLine({ day: "9 December", hidden: 0 }, "fintech")).toBe("Nothing in Fintech judged 9 December");
  });

  it("says so when the reader hid everything judged that day, rather than that nothing was judged", () => {
    const list = todayList([item("s", ["cs.CR"], 3)], now, { hidden: new Set(["s"]) }, new Set());
    expect(list.rows).toEqual([]);
    expect(emptyLine(list, undefined)).toBe("You marked every paper judged today Not for me");
    expect(emptyLine(list, "security")).toBe("You marked every paper in Security judged today Not for me");
  });

  it("has no day before any paper is judged", () => {
    const list = todayList([], now, {}, new Set());
    expect(list.day).toBeUndefined();
    expect(emptyLine(list, undefined)).toBe("Nothing judged yet");
    expect(emptyLine(list, "fintech")).toBe("Nothing in Fintech judged yet");
  });
});

describe("a short day on Today", () => {
  const papers = (day: number, prefix: string, n: number, cats = ["cs.CR"]) => Array.from({ length: n }, (_, k) => item(`${prefix}${k}`, cats, 5 - (k % 5), at(day)));
  const scored = (day: number, prefix: string, scores: number[]) => scores.map((o, k) => item(`${prefix}${k}`, ["cs.CR"], o, at(day)));
  // yesterday's papers score 5, 2 and 1, Thursday's in between: the fill mixes the two days by score
  const short = [...scored(12, "t", [5, 4]), ...scored(11, "y", [5, 2, 1]), ...scored(10, "th", [4, 4, 3, 3, 3, 1])];
  const rows = (l: ReturnType<typeof todayList>) => l.rows.map((r) => `${r.item.paper.id}${r.undo ? "(undo)" : ""}${r.day ? ` ${r.day}` : ""}`);

  it("fills to 10 and labels the rows that fill in with their day", () => {
    const list = todayList(short, now, {}, new Set());
    expect(rows(list)).toEqual(["t0", "t1", "y0 yesterday", "th0 Thursday", "th1 Thursday", "th2 Thursday", "th3 Thursday", "th4 Thursday", "y1 yesterday", "th5 Thursday"]);
    expect(list).toMatchObject({ total: 2, shown: 2, filled: 8, hidden: 0, day: "today" });
    expect(countLine(list, list.day!)).toBe("2 papers judged today, then 8 from earlier days");
  });

  it("keeps a slot with Undo on the latest day, and the next earlier paper fills the end once it has gone", () => {
    const during = todayList(short, now, { hidden: new Set(["t0"]) }, new Set(["t0"]));
    expect(rows(during).slice(0, 3)).toEqual(["t0(undo)", "t1", "y0 yesterday"]);
    expect(during).toMatchObject({ total: 1, shown: 1, filled: 8, hidden: 1 });
    expect(countLine(during, during.day!)).toBe("1 paper judged today, then 8 from earlier days");
    const after = todayList(short, now, { hidden: new Set(["t0"]) }, new Set());
    expect(rows(after)).toEqual([...rows(during).slice(1), "y2 yesterday"]);
  });

  it("keeps a slot with Undo on an earlier day too", () => {
    const list = todayList(short, now, { hidden: new Set(["y1"]) }, new Set(["y1"]));
    expect(rows(list)[8]).toBe("y1(undo) yesterday");
    expect(list).toMatchObject({ total: 2, shown: 2, filled: 7 });
  });

  it("says why the latest day has none before naming the earlier ones", () => {
    const fin = [...papers(12, "t", 2), ...papers(11, "f", 3, ["q-fin.TR"])];
    const list = todayList(fin, now, { industry: "fintech" }, new Set());
    expect(list).toMatchObject({ total: 0, shown: 0, filled: 3 });
    expect(countLine(list, list.day!, "fintech")).toBe("Nothing in Fintech judged today: 3 papers from earlier days");
    const hid = todayList(fin, now, { hidden: new Set(["t0", "t1"]) }, new Set());
    expect(countLine(hid, hid.day!)).toBe("You marked every paper judged today Not for me: 3 papers from earlier days");
  });

  it("has no count line when the only row is one just hidden, with Undo", () => {
    const list = todayList([item("only", ["cs.CR"], 3)], now, { hidden: new Set(["only"]) }, new Set(["only"]));
    expect(list.rows.map((r) => r.undo)).toEqual([true]);
    expect(list).toMatchObject({ total: 0, filled: 0 });
    expect(hasCount(list)).toBe(false);
    expect(hasCount(todayList(short, now, {}, new Set()))).toBe(true);
    expect(hasCount(todayList(short, now, { industry: "fintech" }, new Set()))).toBe(false);
    expect(hasCount({ total: 0, filled: 3 })).toBe(true);
  });

  it("looks exactly as before on a full day", () => {
    const full = papers(12, "t", 12);
    const list = todayList([...full, ...papers(11, "y", 5)], now, {}, new Set());
    expect(list).toEqual(todayList(full, now, {}, new Set()));
    expect(list.rows.every((r) => r.day === undefined)).toBe(true);
    expect(countLine(list, list.day!)).toBe("Top 10 of 12 papers judged today");
  });
});

describe("rowDay", () => {
  it.each([
    [11, "yesterday"],
    [10, "Thursday"],
    [6, "Sunday"],
    [5, "5 December"],
  ])("names 2026-12-%i, seen on Saturday 12 December", (day, word) => {
    expect(rowDay(new Date(2026, 11, day, 6, 31), now)).toBe(word);
  });
});

describe("formatDay", () => {
  it("names the day", () => {
    expect(formatDay(now)).toBe("Saturday 12 December");
  });
});

describe("todayList", () => {
  const items = [item("a", ["cs.CR"], 5), item("b", ["cs.CR"], 4), item("c", ["cs.CR"], 3)];
  const ids = (r: ReturnType<typeof todayList>) => r.rows.map((x) => `${x.item.paper.id}${x.undo ? "(undo)" : ""}`);

  it("keeps a paper hidden just now in its slot, with Undo", () => {
    const r = todayList(items, now, { hidden: new Set(["b"]) }, new Set(["b"]));
    expect(ids(r)).toEqual(["a", "b(undo)", "c"]);
    expect(r.rows.map((x) => x.item.rank)).toEqual([1, 2, 3]);
    expect(r.total).toBe(2);
  });

  it("leaves out papers hidden before that", () => {
    const r = todayList(items, now, { hidden: new Set(["a", "b"]) }, new Set(["b"]));
    expect(ids(r)).toEqual(["b(undo)", "c"]);
    expect(r.total).toBe(1);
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
    const scores = r.rows.map((x) => rowFacts(x.item, readerWeights(mix)).score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it("stops at the size, hidden rows included", () => {
    expect(ids(todayList(items, now, { hidden: new Set(["a"]) }, new Set(["a"]), 2))).toEqual(["a(undo)", "b"]);
  });
});

describe("beforeHiding", () => {
  const P = item("P", ["cs.CR"], 5).paper;
  const before = (freshDown: string[], inTotals: boolean) =>
    beforeHiding({ liked: [], disliked: [P] }, new Map([["P", -1]]), new Set(["P"]), new Set(freshDown), inTotals, []);

  it("takes back the dislike a fresh press added, and never an older thumbs-down", () => {
    expect(before(["P"], true).taste.disliked).toEqual([]);
    const older = before([], true);
    expect(older.taste.disliked.map((p) => p.id)).toEqual(["P"]);
    expect(older.feedback.get("P")).toBe(-1);
  });

  it("puts a saved paper a fresh press took out back among the liked ones, once", () => {
    const Q = item("Q", ["cs.CR"], 4).paper;
    const back = (freshDown: string[], liked = [Q]) =>
      beforeHiding({ liked, disliked: [P] }, new Map(), new Set(["P"]), new Set(freshDown), false, [P, Q]).taste;
    expect(back(["P"]).liked.map((p) => p.id)).toEqual(["Q", "P"]);
    expect(back(["P"]).disliked).toEqual([]);
    // an older thumbs-down stays a dislike, and a paper already liked isn't added twice
    expect(back([]).liked.map((p) => p.id)).toEqual(["Q"]);
    expect(back(["P"], [Q, P]).liked.map((p) => p.id)).toEqual(["Q", "P"]);
  });

  it("gives back one thumb only for a signed-in reader's fresh thumbs-down", () => {
    expect(before(["P"], true).feedback.get("P")).toBe(0);
    expect(before(["P"], false).feedback.get("P")).toBe(-1);
  });
});
