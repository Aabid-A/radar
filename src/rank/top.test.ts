import { describe, expect, it } from "vitest";
import { RANK_CONFIG } from "@/config/industries";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import type { Item } from "@/store/types";
import { mixToWeights } from "./mix";
import { rankItems, rerank } from "./rank";
import { parseSince, sinceDate, topList } from "./top";

const item = (id: string, o: number, c: number, d: number, b: number): Item => ({
  paper: {
    id, title: `Paper ${id}`, authors: ["A"], abstract: "x", categories: ["cs.CR"],
    publishedAt: "2026-12-09T10:00:00Z", updatedAt: "2026-12-09T10:00:00Z", absUrl: `u/${id}`, pdfUrl: null,
  },
  judged: { opportunity: o, opportunityReason: "o", commercial: c, commercialReason: "c", difficulty: d, difficultyReason: "d", barriers: b, barriersReason: "b" },
  citationCount: null, repos: [],
});

// 625 papers: every combination of the four scores.
const all: Item[] = [];
for (let o = 1; o <= 5; o++) for (let c = 1; c <= 5; c++) for (let d = 1; d <= 5; d++) for (let b = 1; b <= 5; b++) all.push(item(`${o}${c}${d}${b}`, o, c, d, b));

describe("sinceDate", () => {
  const now = new Date("2026-12-10T12:00:00Z");
  it("goes back 7 or 30 days, or not at all", () => {
    expect(sinceDate("week", now)).toBe("2026-12-03");
    expect(sinceDate("month", now)).toBe("2026-11-10");
    expect(sinceDate("any", now)).toBeUndefined();
  });
  it("reads only known values", () => {
    expect(parseSince("week")).toBe("week");
    expect(parseSince("year")).toBe("any");
    expect(parseSince(undefined)).toBe("any");
  });
});

describe("topList", () => {
  const feedback = new Map<string, number>();
  const { items, candidates } = topList(all, RANK_CONFIG.weights, feedback);

  it("ranks the official top ten first, then candidates numbered after them, with no paper twice", () => {
    expect(items.map((i) => i.paper.id)).toEqual(rankItems(all, 10, feedback).map((i) => i.paper.id));
    expect(candidates[0]?.rank).toBe(11);
    const ids = [...items, ...candidates].map((i) => i.paper.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeLessThan(all.length / 4);
  });

  it("keeps each lattice mix's own top ten in the pool", () => {
    const pool = [...items, ...candidates];
    for (const mix of [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 50, y: 25 }]) {
      const best = rerank(all, mixToWeights(mix, RANK_CONFIG.weights)).map((i) => i.paper.id);
      expect(rerank(pool, mixToWeights(mix, RANK_CONFIG.weights)).map((i) => i.paper.id)).toEqual(best);
    }
  });
});

describe("listItems filters", () => {
  it("keeps papers in the categories and published on or after the date", async () => {
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    const paper = (id: string, cat: string, at: string) => ({ ...item(id, 3, 3, 3, 3).paper, categories: [cat], publishedAt: at });
    await store.savePapers([paper("a", "cs.CR", "2026-12-08T00:00:00Z"), paper("b", "cs.CR", "2026-10-01T00:00:00Z"), paper("c", "cs.SE", "2026-12-08T00:00:00Z")]);
    for (const id of ["a", "b", "c"]) await store.saveScores(id, item(id, 3, 3, 3, 3).judged);
    const ids = async (f: Parameters<typeof store.listItems>[0]) => (await store.listItems(f)).map((i) => i.paper.id).sort();
    expect(await ids({})).toEqual(["a", "b", "c"]);
    expect(await ids({ categories: ["cs.CR"] })).toEqual(["a", "b"]);
    expect(await ids({ categories: ["cs.CR"], since: "2026-12-01" })).toEqual(["a"]);
    expect(await ids({ categories: [] })).toEqual([]);
  });
});
