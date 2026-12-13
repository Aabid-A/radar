import { describe, expect, it } from "vitest";
import { RANK_CONFIG } from "@/config/industries";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import type { Item } from "@/store/types";
import { mixToWeights, presetPoints, sameMix, type Mix } from "./mix";
import { boostRanked, combinedScore, rankItems, rerank } from "./rank";
import { parseSince, reachable, sinceDate, topList } from "./top";
import { applyView } from "./view";

const item = (id: string, o: number, c: number, d: number, b: number): Item => ({
  paper: {
    id, title: `Paper ${id}`, authors: ["A"], abstract: "x", categories: ["cs.CR"],
    publishedAt: "2026-12-09T10:00:00Z", updatedAt: "2026-12-09T10:00:00Z", absUrl: `u/${id}`, pdfUrl: null,
  },
  judged: { opportunity: o, opportunityReason: "o", commercial: c, commercialReason: "c", difficulty: d, difficultyReason: "d", barriers: b, barriersReason: "b" , scale: 5 as const},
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

describe("topList for a reader's mix and limits", () => {
  // 2,000 papers with random scores and citations: corners and edges of the pad leave many
  // ties, which a lattice alone gets wrong just off its points
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const level = () => 1 + Math.floor(rand() * 5);
  const many: Item[] = Array.from({ length: 2000 }, (_, n) => ({ ...item(`p${n}`, level(), level(), level(), level()), citationCount: rand() < 0.5 ? null : Math.floor(rand() * 50) }));
  const feedback = new Map<string, number>();
  const official = presetPoints(RANK_CONFIG.weights)[0]!.mix;
  const weightsAt = (m: Mix) => (sameMix(m, official) ? RANK_CONFIG.weights : mixToWeights(m, RANK_CONFIG.weights));
  const ids = (l: Item[]) => l.map((i) => i.paper.id);

  it("holds the exact top ten for the mix in the link, between lattice points too", () => {
    const mixes: Mix[] = [{ x: 1, y: 1 }, { x: 99, y: 0 }, { x: 0, y: 63 }, { x: 37, y: 100 }, { x: 13, y: 88 }];
    for (let k = 0; k < 40; k++) mixes.push({ x: Math.floor(rand() * 101), y: Math.floor(rand() * 101) });
    for (const mix of mixes) {
      const top = topList(many, RANK_CONFIG.weights, feedback, { mix });
      expect(ids(rerank([...top.items, ...top.candidates], weightsAt(mix))), `mix ${mix.x},${mix.y}`).toEqual(ids(rerank(many, weightsAt(mix))));
    }
  });

  it("fills the list from every paper within the limits, at the official point and at a mix", () => {
    const view = { maxDifficulty: 1, maxBarriers: 2 };
    const within = applyView(many, view);
    const top = topList(many, RANK_CONFIG.weights, feedback, { view });
    expect(ids(applyView([...top.items, ...top.candidates], view).slice(0, 10))).toEqual(ids(rankItems(within, 10, feedback)));
    const mix = { x: 3, y: 1 };
    const mixed = topList(many, RANK_CONFIG.weights, feedback, { mix, view });
    expect(ids(rerank(applyView([...mixed.items, ...mixed.candidates], view), weightsAt(mix)))).toEqual(ids(rerank(within, weightsAt(mix))));
  });
});

describe("topList with a personal boost (ADR 0006)", () => {
  it("needs a boost only for reachable papers: the lists come out the same", () => {
    let seed = 5;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const lv = () => 1 + Math.floor(rand() * 5);
    const papers: Item[] = Array.from({ length: 2000 }, (_, n) => ({ ...item(`q${n}`, lv(), lv(), lv(), lv()), citationCount: rand() < 0.5 ? null : Math.floor(rand() * 50) }));
    const feedback = new Map<string, number>([["q1", 2], ["q2", -1]]);
    // worst case: the strongest papers lose the most and the weaker ones gain the most
    const w = RANK_CONFIG.personalWeight;
    const full = new Map(papers.map((i) => [i.paper.id, combinedScore(i.judged) >= 14 ? -w : w * (0.9 + rand() * 0.1)]));
    for (const view of [undefined, { maxDifficulty: 2, maxBarriers: 3 }, { maxDifficulty: 1, maxBarriers: 1 }]) {
      const near = reachable(papers, feedback, view);
      expect(near.size).toBeLessThan(papers.length);
      const some = new Map([...full].filter(([id]) => near.has(id)));
      const a = topList(papers, RANK_CONFIG.weights, feedback, { view, boost: full });
      const b = topList(papers, RANK_CONFIG.weights, feedback, { view, boost: some });
      const firstTen = (t: typeof a) => applyView([...t.items, ...t.candidates], view ?? { maxDifficulty: 5, maxBarriers: 5 }).slice(0, 10).map((i) => i.paper.id);
      expect(b.items.map((i) => i.paper.id)).toEqual(a.items.map((i) => i.paper.id));
      expect(firstTen(b)).toEqual(firstTen(a));
    }
  });

  it("ranks by the boost on top of the official score, and keeps the pool exact for limits", () => {
    const feedback = new Map<string, number>();
    const plain = topList(all, RANK_CONFIG.weights, feedback);
    const low = all.find((i) => i.judged.opportunity === 3 && i.judged.difficulty === 3)!;
    const boost = new Map([[low.paper.id, 100]]);
    const mine = topList(all, RANK_CONFIG.weights, feedback, { boost });
    expect(mine.items[0]?.paper.id).toBe(low.paper.id);
    expect(mine.items.slice(1).map((i) => i.paper.id)).toEqual(plain.items.slice(0, 9).map((i) => i.paper.id));
    const view = { maxDifficulty: 2, maxBarriers: 5 };
    const limited = topList(all, RANK_CONFIG.weights, feedback, { boost, view });
    const expected = boostRanked(rankItems(applyView(all, view), all.length, feedback), boost, 10).map((i) => i.paper.id);
    expect(applyView([...limited.items, ...limited.candidates], view).slice(0, 10).map((i) => i.paper.id)).toEqual(expected);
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
    const repo = (fullName: string, stars: number) => ({ fullName, stars, pushedAt: "2026-12-01T00:00:00Z" });
    await store.saveEnrichment("a", { citations: { citationCount: 4, cited: [], citing: [] }, repos: [repo("x/low", 1), repo("x/high", 9)] });
    await store.saveEnrichment("c", { citations: { citationCount: 1, cited: [], citing: [] }, repos: [repo("y/other", 5)] });
    const [a] = await store.listItems({ categories: ["cs.CR"], since: "2026-12-01" });
    expect(a?.repos.map((r) => r.fullName)).toEqual(["x/high", "x/low"]);
    expect((await store.listItems({ categories: ["cs.SE"] }))[0]?.repos.map((r) => r.fullName)).toEqual(["y/other"]);
  });
});
