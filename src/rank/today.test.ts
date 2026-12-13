import { afterEach, describe, expect, it, vi } from "vitest";
import { RANK_CONFIG } from "@/config/industries";
import { TODAY_VISIT_KEY, type Item } from "@/store/types";
import { mixToWeights } from "./mix";
import { isIndustry, rerank } from "./rank";
import { dayCutoff, daysBeforeCutoff, FILL_DAYS, todayItems } from "./today";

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

  it("puts the papers judged on the latest day first, midnight included, from every industry", () => {
    const r = todayItems(items);
    expect(ids(r)).toEqual(["sec", "fin", "dev", "old"]);
    expect(r.total).toBe(3);
    expect(r.judgedAt).toBe(at(10, 9));
  });

  it("works out the day before the industry filter, so an industry can have only earlier papers", () => {
    const r = todayItems([item("sec", "cs.CR", 3, at(10, 9)), item("fin", "q-fin.TR", 5, at(9, 9))], { industry: "fintech" });
    expect(ids(r)).toEqual(["fin"]);
    expect(r.total).toBe(0);
    expect(r.judgedAt).toBe(at(10, 9));
  });

  it("has no day before anything is judged", () => {
    expect(todayItems([])).toEqual({ items: [], total: 0 });
  });

  it("narrows to one industry", () => {
    expect(ids(todayItems(items, { industry: "fintech" }))).toEqual(["fin"]);
  });

  it("leaves out hidden items", () => {
    const r = todayItems(items, { hidden: new Set(["sec", "old"]) });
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

describe("todayItems on a short day", () => {
  const day = (d: number, prefix: string, n: number, cat = "cs.CR") =>
    Array.from({ length: n }, (_, k) => item(`${prefix}${k}`, cat, 1 + (k % 5), at(d, 6, 31)));

  it("fills up to 10 with the best from the days before, whatever day each was judged", () => {
    const r = todayItems([...day(12, "t", 2), ...day(11, "y", 3), ...day(9, "w", 6)]);
    // ties go by id, as everywhere else
    expect(ids(r)).toEqual(["t1", "t0", "w4", "w3", "w2", "y2", "w1", "y1", "w0", "w5"]);
    expect(r.items.map((i) => i.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(r.total).toBe(2);
    expect(r.judgedAt).toBe(at(12, 6, 31));
  });

  it("puts a better earlier paper after every paper of the latest day", () => {
    const r = todayItems([item("today", "cs.CR", 1, at(12, 6, 31)), item("yesterday", "cs.CR", 5, at(11, 6, 31))]);
    expect(ids(r)).toEqual(["today", "yesterday"]);
  });

  it("leaves a full day exactly as it was", () => {
    const full = day(12, "t", 12);
    expect(todayItems([...full, ...day(11, "y", 5, "cs.CR").map((i) => ({ ...i, judged: { ...i.judged, opportunity: 5 } }))])).toEqual(todayItems(full));
  });

  it(`fills only from the ${FILL_DAYS} days before the latest one`, () => {
    const r = todayItems([...day(12, "t", 1), item("edge", "cs.CR", 1, at(12 - FILL_DAYS, 0)), item("gone", "cs.CR", 5, at(11 - FILL_DAYS, 23, 59))]);
    expect(ids(r)).toEqual(["t0", "edge"]);
    expect(ids(todayItems([...day(12, "t", 1), ...day(11, "y", 2)], {}, undefined, 10, 0))).toEqual(["t0"]);
  });

  it("leaves hidden papers and other industries out of the fill", () => {
    const r = todayItems([...day(12, "t", 1, "q-fin.TR"), ...day(11, "y", 3), ...day(11, "f", 2, "q-fin.TR")], { industry: "fintech", hidden: new Set(["f1"]) });
    expect(ids(r)).toEqual(["t0", "f0"]);
  });

  it("stops at the size", () => {
    expect(todayItems([...day(12, "t", 2), ...day(11, "y", 9)], {}, undefined, 4).items).toHaveLength(4);
  });
});

describe("daysBeforeCutoff", () => {
  it("is the cutoff of a day that many calendar days before", () => {
    expect(daysBeforeCutoff(at(12, 6, 31), 0)).toBe(dayCutoff(at(12, 6, 31)));
    expect(daysBeforeCutoff(at(12, 6, 31), 7)).toBe(dayCutoff(at(5, 12)));
  });
});

it("keeps the stored Today visits' key out of the industries", () => {
  expect(isIndustry(TODAY_VISIT_KEY)).toBe(false);
});
