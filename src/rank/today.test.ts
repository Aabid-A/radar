import { describe, expect, it } from "vitest";
import { RANK_CONFIG } from "@/config/industries";
import { TODAY_VISIT_KEY, type Item } from "@/store/types";
import { mixToWeights } from "./mix";
import { isIndustry, rerank } from "./rank";
import { nextVisit } from "./visits";
import { todayCutoff, todayItems } from "./today";

const now = new Date("2026-12-10T12:00:00Z");
const day = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();

const item = (id: string, cat: string, o: number, judgedAt: string | undefined): Item => ({
  paper: {
    id, title: `Paper ${id}`, authors: ["A"], abstract: "x", categories: [cat],
    publishedAt: "2026-12-09T10:00:00Z", updatedAt: "2026-12-09T10:00:00Z", absUrl: `u/${id}`, pdfUrl: null,
  },
  judged: { opportunity: o, opportunityReason: "o", commercial: 3, commercialReason: "c", difficulty: 3, difficultyReason: "d", barriers: 3, barriersReason: "b" },
  citationCount: null, repos: [], judgedAt,
});

const ids = (r: { items: { paper: { id: string } }[] }) => r.items.map((i) => i.paper.id);

describe("todayItems", () => {
  const items = [item("sec", "cs.CR", 5, day(1)), item("fin", "q-fin.TR", 4, day(2)), item("dev", "cs.SE", 3, day(3)), item("old", "cs.CR", 5, day(20))];

  it("on a first visit takes the best of the past 7 days from every industry", () => {
    const r = todayItems(items, now);
    expect(ids(r)).toEqual(["sec", "fin", "dev"]);
    expect(r.newCount).toBe(3);
    expect(todayCutoff(undefined, now)).toBe(day(7));
  });

  it("takes only items judged after the previous visit ended", () => {
    const visit = nextVisit(nextVisit(undefined, new Date(day(2.5))), new Date(day(2.4)));
    expect(ids(todayItems(items, now, { visit }))).toEqual(["sec", "fin"]);
    // inside the same visit the cutoff holds
    const same = nextVisit(nextVisit(nextVisit(undefined, new Date(day(5))), new Date(day(0.01))), new Date(day(0.005)));
    expect(todayItems(items, now, { visit: same }).items.length).toBe(3);
  });

  it("returns a zero count when nothing is new", () => {
    const visit = { seenBefore: null, lastSeen: day(0.5) };
    const r = todayItems(items, now, { visit });
    expect(r).toEqual({ items: [], newCount: 0 });
  });

  it("narrows to one industry", () => {
    expect(ids(todayItems(items, now, { industry: "fintech" }))).toEqual(["fin"]);
  });

  it("leaves out hidden items", () => {
    const r = todayItems(items, now, { hidden: new Set(["sec"]) });
    expect(ids(r)).toEqual(["fin", "dev"]);
    expect(r.newCount).toBe(2);
  });

  it("skips items with no judged time", () => {
    expect(ids(todayItems([item("x", "cs.CR", 5, undefined)], now))).toEqual([]);
  });

  it("orders by thumbs, personal boost and the mix", () => {
    const two = [item("a", "cs.CR", 4, day(1)), item("b", "cs.CR", 3, day(1))];
    expect(ids(todayItems(two, now))).toEqual(["a", "b"]);
    expect(ids(todayItems(two, now, { boost: new Map([["b", 5]]) }))).toEqual(["b", "a"]);
    expect(ids(todayItems(two, now, { feedback: new Map([["b", 10]]) }))).toEqual(["b", "a"]);
    // the reader's mix sets the weights: Today orders like rerank does for that point
    const hard = item("hard", "cs.CR", 5, day(1));
    const easy = { ...item("easy", "cs.CR", 1, day(1)), judged: { ...item("easy", "cs.CR", 1, day(1)).judged, difficulty: 1, barriers: 1 } };
    const pair = [hard, easy];
    const orders = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }].map((mix) => {
      const got = ids(todayItems(pair, now, { mix }));
      expect(got).toEqual(rerank(pair, mixToWeights(mix, RANK_CONFIG.weights)).map((i) => i.paper.id));
      return got.join();
    });
    expect(new Set(orders).size).toBeGreaterThan(1);
  });

  it("returns at most 10, with the count of all that qualified", () => {
    const many = Array.from({ length: 14 }, (_, n) => item(`p${String(n).padStart(2, "0")}`, "cs.CR", 1 + (n % 5), day(1)));
    const r = todayItems(many, now);
    expect(r.items).toHaveLength(10);
    expect(r.newCount).toBe(14);
    expect(r.items.map((i) => i.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
});

it("keeps the Today visit key out of the industries", () => {
  expect(isIndustry(TODAY_VISIT_KEY)).toBe(false);
});
