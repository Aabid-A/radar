import { afterEach, describe, expect, it, vi } from "vitest";
import { RANK_CONFIG } from "@/config/industries";
import { TODAY_VISIT_KEY, type Item } from "@/store/types";
import { mixToWeights } from "./mix";
import { isIndustry, rerank } from "./rank";
import { dayCutoff, todayItems } from "./today";

/** A time on the laptop's own clock, as the stored judged times are read. */
const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m).toISOString();

const item = (id: string, cat: string, o: number, judgedAt: string | undefined): Item => ({
  paper: {
    id, title: `Paper ${id}`, authors: ["A"], abstract: "x", categories: [cat],
    publishedAt: "2026-12-09T10:00:00Z", updatedAt: "2026-12-09T10:00:00Z", absUrl: `u/${id}`, pdfUrl: null,
  },
  judged: { opportunity: o, opportunityReason: "o", commercial: 3, commercialReason: "c", difficulty: 3, difficultyReason: "d", barriers: 3, barriersReason: "b" , scale: 5 as const},
  citationCount: null, repos: [], judgedAt,
});

const ids = (r: { items: { paper: { id: string } }[] }) => r.items.map((i) => i.paper.id);

describe("dayCutoff", () => {
  it("is the last millisecond before the local midnight that began the day", () => {
    const midnight = new Date(2026, 11, 10).getTime();
    for (const t of [at(10, 0), at(10, 6, 31), new Date(2026, 11, 10, 23, 59, 59, 999).toISOString()]) {
      expect(new Date(dayCutoff(t)).getTime()).toBe(midnight - 1);
    }
  });

  describe("in another time zone", () => {
    afterEach(() => vi.unstubAllEnvs());

    it.each([
      // zone, judged, the midnight that began its local day
      ["Europe/Berlin", "2026-12-11T23:30:00.000Z", "2026-12-11T23:00:00.000Z"], // already the 12th there
      ["America/New_York", "2026-12-12T03:00:00.000Z", "2026-12-11T05:00:00.000Z"], // still the 11th there
      ["Europe/London", "2026-03-29T18:00:00.000Z", "2026-03-29T00:00:00.000Z"], // a 23-hour day
      ["Europe/London", "2026-10-25T23:30:00.000Z", "2026-10-24T23:00:00.000Z"], // a 25-hour day
    ])("follows the clock in %s at %s", (zone, judged, midnight) => {
      vi.stubEnv("TZ", zone);
      expect(new Date(dayCutoff(judged)).getTime()).toBe(Date.parse(midnight) - 1);
    });
  });
});

describe("todayItems", () => {
  const items = [item("sec", "cs.CR", 5, at(10, 9)), item("fin", "q-fin.TR", 4, at(10, 6, 31)), item("dev", "cs.SE", 3, at(10, 0)), item("old", "cs.CR", 5, at(9, 23, 59))];

  it("takes the papers judged on the latest day, midnight included, from every industry", () => {
    const r = todayItems(items);
    expect(ids(r)).toEqual(["sec", "fin", "dev"]);
    expect(r.total).toBe(3);
    expect(r.judgedAt).toBe(at(10, 9));
  });

  it("works out the day before the industry filter, so an industry can be empty that day", () => {
    const r = todayItems([item("sec", "cs.CR", 3, at(10, 9)), item("fin", "q-fin.TR", 5, at(9, 9))], { industry: "fintech" });
    expect(r).toEqual({ items: [], total: 0, judgedAt: at(10, 9) });
  });

  it("has no day before anything is judged", () => {
    expect(todayItems([])).toEqual({ items: [], total: 0 });
  });

  it("narrows to one industry", () => {
    expect(ids(todayItems(items, { industry: "fintech" }))).toEqual(["fin"]);
  });

  it("leaves out hidden items", () => {
    const r = todayItems(items, { hidden: new Set(["sec"]) });
    expect(ids(r)).toEqual(["fin", "dev"]);
    expect(r.total).toBe(2);
  });

  it("skips items with no judged time", () => {
    expect(ids(todayItems([item("x", "cs.CR", 5, undefined)]))).toEqual([]);
  });

  it("orders by thumbs, personal boost and the mix", () => {
    const two = [item("a", "cs.CR", 4, at(10, 9)), item("b", "cs.CR", 3, at(10, 9))];
    expect(ids(todayItems(two))).toEqual(["a", "b"]);
    // a point of opportunity on 1-5 is 6.75 points of combined score on the 1-10 range (3 x 9/4)
    expect(ids(todayItems(two, { boost: new Map([["b", 7]]) }))).toEqual(["b", "a"]);
    expect(ids(todayItems(two, { feedback: new Map([["b", 10]]) }))).toEqual(["b", "a"]);
    // the reader's mix sets the weights: Today orders like rerank does for that point
    const hard = item("hard", "cs.CR", 5, at(10, 9));
    const easy = { ...item("easy", "cs.CR", 1, at(10, 9)), judged: { ...item("easy", "cs.CR", 1, at(10, 9)).judged, difficulty: 1, barriers: 1 } };
    const pair = [hard, easy];
    const orders = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 100 }, { x: 100, y: 100 }].map((mix) => {
      const got = ids(todayItems(pair, { mix }));
      expect(got).toEqual(rerank(pair, mixToWeights(mix, RANK_CONFIG.weights)).map((i) => i.paper.id));
      return got.join();
    });
    expect(new Set(orders).size).toBeGreaterThan(1);
  });

  it("returns at most 10, with the count of all that qualified", () => {
    const many = Array.from({ length: 14 }, (_, n) => item(`p${String(n).padStart(2, "0")}`, "cs.CR", 1 + (n % 5), at(10, 9)));
    const r = todayItems(many);
    expect(r.items).toHaveLength(10);
    expect(r.total).toBe(14);
    expect(r.items.map((i) => i.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
});

it("keeps the stored Today visits' key out of the industries", () => {
  expect(isIndustry(TODAY_VISIT_KEY)).toBe(false);
});
