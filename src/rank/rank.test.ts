import { describe, expect, it } from "vitest";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import type { Item } from "@/store/types";
import { publishBriefings } from "./publish";
import { RANK_CONFIG } from "@/config/industries";
import { mixToWeights } from "./mix";
import { combinedScore, isWeek, itemsFor, overallScore, rankItems, rerank, weekOf, type Weights } from "./rank";

const judged = (o: number, c = 3, d = 3, b = 1) => ({
  opportunity: o, opportunityReason: `why ${o}`, commercial: c, commercialReason: "c",
  difficulty: d, difficultyReason: "d", barriers: b, barriersReason: "b", scale: 5 as const,
});
const item = (id: string, o: number, extra: Partial<Item> & { cat?: string; at?: string } = {}): Item => ({
  paper: {
    id, title: `Paper ${id}`, authors: ["A"], abstract: "x", categories: [extra.cat ?? "cs.CR"],
    publishedAt: extra.at ?? "2026-12-09T10:00:00Z", updatedAt: "2026-12-09T10:00:00Z", absUrl: `https://arxiv.org/abs/${id}`, pdfUrl: null,
  },
  judged: judged(o), citationCount: extra.citationCount ?? null, repos: extra.repos ?? [],
});

describe("weeks", () => {
  it("names a week by its Monday", () => {
    expect(weekOf(new Date("2026-12-09T10:00:00Z"))).toBe("2026-12-07");
    expect(weekOf(new Date("2026-12-07T00:00:00Z"))).toBe("2026-12-07");
    expect(weekOf(new Date("2026-12-13T23:59:59Z"))).toBe("2026-12-07");
  });
  it("accepts only Mondays", () => {
    expect(isWeek("2026-12-07")).toBe(true);
    expect(isWeek("2026-12-08")).toBe(false);
    expect(isWeek("nope")).toBe(false);
  });
});

describe("ranking", () => {
  it("weights opportunity up and difficulty and barriers down", () => {
    expect(combinedScore(judged(5, 3, 1, 1))).toBeGreaterThan(combinedScore(judged(5, 3, 4, 4)));
    expect(combinedScore(judged(5))).toBeGreaterThan(combinedScore(judged(2)));
  });
  it("returns the top 10, numbered from 1", () => {
    const ranked = rankItems(Array.from({ length: 15 }, (_, n) => item(`p${n}`, (n % 5) + 1)));
    expect(ranked).toHaveLength(10);
    expect(ranked.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(ranked[0]!.judged.opportunity).toBe(5);
  });
  it("breaks ties by citations, then id", () => {
    const ranked = rankItems([item("b", 4), item("a", 4), item("c", 4, { citationCount: 9 })]);
    expect(ranked.map((r) => r.paper.id)).toEqual(["c", "a", "b"]);
  });
  it("keeps only the industry's categories within the week", () => {
    const all = [
      item("in", 3),
      item("other-industry", 5, { cat: "q-fin.TR" }),
      item("last-week", 5, { at: "2026-12-06T23:00:00Z" }),
      item("next-week", 5, { at: "2026-12-14T00:00:00Z" }),
    ];
    expect(itemsFor(all, "security", "2026-12-07").map((i) => i.paper.id)).toEqual(["in"]);
  });
});

describe("reranking by a reader's weights", () => {
  const easy = item("easy", 2, { }); // low opportunity
  const hard = item("hard", 5);
  hard.judged = judged(5, 3, 5, 1);
  easy.judged = judged(2, 3, 1, 1);
  it("matches the official order with the default weights", () => {
    expect(rerank([easy, hard], { opportunity: 3, commercial: 2, difficulty: -1, barriers: -1 }).map((i) => i.paper.id)).toEqual(["hard", "easy"]);
  });
  it("puts an easy build first when difficulty weighs heavily", () => {
    const r = rerank([hard, easy], { opportunity: 1, commercial: 0, difficulty: -5, barriers: 0 });
    expect(r.map((i) => [i.paper.id, i.rank])).toEqual([["easy", 1], ["hard", 2]]);
    expect(r[0]!.combined).toBe(combinedScore(easy.judged, { opportunity: 1, commercial: 0, difficulty: -5, barriers: 0 }));
  });
  it("cuts to the size", () => {
    expect(rerank([easy, hard], { opportunity: 1, commercial: 1, difficulty: 0, barriers: 0 }, 1)).toHaveLength(1);
  });
});

describe("publishing", () => {
  const seed = async () => {
    const store = createStore(openSqlite(":memory:"), () => new Date("2026-12-14T08:00:00Z"));
    await store.migrate();
    for (const [id, o] of [["2612.00001", 5], ["2612.00002", 2]] as const) {
      const it = item(id, o);
      await store.savePapers([it.paper]);
      await store.saveScores(id, it.judged);
    }
    return store;
  };

  it("stores a briefing with scores and reasons", async () => {
    const store = await seed();
    expect(await publishBriefings(store, "2026-12-07", ["security", "fintech"])).toEqual({ published: ["security"], kept: [], empty: ["fintech"] });
    const b = await store.getBriefing("security", "2026-12-07");
    expect(b?.items.map((i) => i.paper.id)).toEqual(["2612.00001", "2612.00002"]);
    expect(b?.items[0]!.judged.opportunityReason).toBe("why 5");
    expect(await store.listBriefingWeeks("security")).toEqual(["2026-12-07"]);
    expect(await store.getBriefing("fintech", "2026-12-07")).toBeUndefined();
  });

  it("freezes the next candidates with the top 10, and older briefings have none", async () => {
    const store = createStore(openSqlite(":memory:"), () => new Date("2026-12-14T08:00:00Z"));
    await store.migrate();
    for (let n = 1; n <= 35; n++) {
      const it = item(`2612.${String(n).padStart(5, "0")}`, (n % 5) + 1);
      await store.savePapers([it.paper]);
      await store.saveScores(it.paper.id, it.judged);
    }
    await publishBriefings(store, "2026-12-07", ["security"]);
    const b = await store.getBriefing("security", "2026-12-07");
    expect(b?.items).toHaveLength(10);
    expect(b?.candidates).toHaveLength(20);
    expect(b?.candidates[0]!.rank).toBe(11);
    await store.publishBriefing("security", "2026-11-30", [b!.items[0]!]);
    expect((await store.getBriefing("security", "2026-11-30"))?.candidates).toEqual([]);
  });

  it("does not change a published briefing", async () => {
    const store = await seed();
    await publishBriefings(store, "2026-12-07", ["security"]);
    const before = await store.getBriefing("security", "2026-12-07");
    const late = item("2612.00003", 5);
    await store.savePapers([late.paper]);
    await store.saveScores(late.paper.id, late.judged);
    await store.saveScores("2612.00002", judged(5));
    expect(await publishBriefings(store, "2026-12-07", ["security"])).toEqual({ published: [], kept: ["security"], empty: [] });
    expect(await store.getBriefing("security", "2026-12-07")).toEqual(before);
  });

  it("lists unscored papers for the judge", async () => {
    const store = await seed();
    const extra = item("2612.00009", 1);
    await store.savePapers([extra.paper]);
    expect((await store.listPapersToJudge(10)).map((p) => p.id)).toEqual(["2612.00009"]);
  });
});

describe("scores on two scales", () => {
  const onTen = (o: number, c = 5, d = 5, b = 1) => ({ ...judged(o, c, d, b), scale: 10 as const });
  const official = RANK_CONFIG.weights;

  it("ranks a 1-5 paper as the 1-10 paper at the same place on its scale: 4 of 5 is 7.75 of 10", () => {
    expect(combinedScore(judged(4, 3, 3, 1))).toBeCloseTo(combinedScore(onTen(7.75, 5.5, 5.5, 1)));
    expect(combinedScore(judged(5, 5, 1, 1))).toBe(combinedScore(onTen(10, 10, 1, 1)));
  });

  it("never reads a 4 of 5 as a 4 of 10", () => {
    const old = { ...item("old", 4), judged: judged(4, 3, 3, 1) };
    const fresh = { ...item("new", 4), judged: onTen(4, 5, 5, 1) };
    expect(rankItems([fresh, old]).map((i) => i.paper.id)).toEqual(["old", "new"]);
    // 7 of 10 is just below 4 of 5 (7.75 of 10), 8 of 10 just above it
    expect(rankItems([old, { ...fresh, judged: onTen(8, 5.5, 5.5, 1) }]).map((i) => i.paper.id)).toEqual(["new", "old"]);
    expect(rankItems([fresh, old].map((i) => (i === fresh ? { ...i, judged: onTen(7, 5.5, 5.5, 1) } : i))).map((i) => i.paper.id)).toEqual(["old", "new"]);
  });

  it("gives the best and worst paper on either scale 100 and 0, and the middle 50", () => {
    for (const best of [judged(5, 5, 1, 1), onTen(10, 10, 1, 1)]) expect(overallScore(combinedScore(best))).toBe(100);
    for (const worst of [judged(1, 1, 5, 5), onTen(1, 1, 10, 10)]) expect(overallScore(combinedScore(worst))).toBe(0);
    expect(overallScore(combinedScore(onTen(5.5, 5.5, 5.5, 5.5)))).toBe(50);
    expect(overallScore(combinedScore(judged(3, 3, 3, 3)), official)).toBe(overallScore(combinedScore(onTen(5.5, 5.5, 5.5, 5.5)), official));
  });

  it("orders the pad's corners the same way on both scales", () => {
    for (const w of [mixToWeights({ x: 0, y: 0 }), mixToWeights({ x: 100, y: 0 }), mixToWeights({ x: 0, y: 100 }), mixToWeights({ x: 100, y: 100 })]) {
      const a = { ...item("a", 4), judged: judged(4, 2, 3, 2) };
      const b = { ...item("b", 4), judged: onTen(5, 9, 6, 2) };
      const sameOnTen = { ...a, judged: onTen(7.75, 3.25, 5.5, 3.25) };
      expect(rerank([a, b], w).map((i) => i.paper.id)).toEqual(rerank([sameOnTen, b], w).map((i) => i.paper.id));
    }
  });
});

describe("overall score", () => {
  /** The paper with the best (or worst) combined score these weights allow: each axis at its high or low end. */
  const extremePaper = (w: Weights, which: "best" | "worst") => {
    const score = (weight: number) => ((weight >= 0) === (which === "best") ? 5 : 1); // on 1-5, as stored before ADR 0013
    return judged(score(w.opportunity), score(w.commercial), score(w.difficulty), score(w.barriers));
  };
  const official = RANK_CONFIG.weights;
  const corners = [mixToWeights({ x: 0, y: 0 }), mixToWeights({ x: 100, y: 100 })];

  it("maps the lowest and highest possible combined scores to 0 and 100", () => {
    for (const w of [official, ...corners]) {
      expect(overallScore(combinedScore(extremePaper(w, "worst"), w), w)).toBe(0);
      expect(overallScore(combinedScore(extremePaper(w, "best"), w), w)).toBe(100);
    }
  });
  it("uses the official weights: 100 for a top paper, 0 for a poor one", () => {
    expect(overallScore(combinedScore(judged(5, 5, 1, 1)))).toBe(100);
    expect(overallScore(combinedScore(judged(1, 1, 5, 5)))).toBe(0);
    expect(overallScore(combinedScore(judged(3, 3, 3, 3)))).toBe(50);
  });
  it("never gives a lower score for a higher combined score, and stays a whole number from 0 to 100", () => {
    for (const w of [official, ...corners]) {
      let last = 0;
      for (let c = -40; c <= 60; c += 0.05) {
        const score = overallScore(c, w);
        expect(score).toBeGreaterThanOrEqual(last);
        expect(Number.isInteger(score) && score >= 0 && score <= 100).toBe(true);
        last = score;
      }
    }
  });
  it("gives papers the order calls a tie the same score, whatever the floating-point noise", () => {
    const w = { opportunity: 1, commercial: 0, difficulty: 0, barriers: 0 };
    const half = 1 + 9 * 0.625; // scales to 62.5, right on the rounding edge
    expect(overallScore(half - 1e-10, w)).toBe(overallScore(half + 1e-10, w));
  });
  it("clamps scores that thumbs or a boost push outside the range, and copes with zero weights", () => {
    expect(overallScore(1000)).toBe(100);
    expect(overallScore(-1000)).toBe(0);
    expect(overallScore(7, { opportunity: 0, commercial: 0, difficulty: 0, barriers: 0 })).toBe(0);
  });
});
