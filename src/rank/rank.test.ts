import { describe, expect, it } from "vitest";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import type { Item } from "@/store/types";
import { publishBriefings } from "./publish";
import { RANK_CONFIG } from "@/config/industries";
import { mixToWeights } from "./mix";
import { combinedScore, isWeek, itemsFor, overallDots, overallLabel, rankItems, rerank, weekOf, type Weights } from "./rank";

const judged = (o: number, c = 3, d = 3, b = 1) => ({
  opportunity: o, opportunityReason: `why ${o}`, commercial: c, commercialReason: "c",
  difficulty: d, difficultyReason: "d", barriers: b, barriersReason: "b",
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

describe("overall score", () => {
  /** The paper with the best (or worst) combined score these weights allow: each axis at its high or low end. */
  const extremePaper = (w: Weights, which: "best" | "worst") => {
    const score = (weight: number) => ((weight >= 0) === (which === "best") ? 5 : 1);
    return judged(score(w.opportunity), score(w.commercial), score(w.difficulty), score(w.barriers));
  };
  const official = RANK_CONFIG.weights;
  const corners = [mixToWeights({ x: 0, y: 0 }), mixToWeights({ x: 100, y: 100 })];

  it("maps the lowest and highest possible combined scores to 1 and 5", () => {
    for (const w of [official, ...corners]) {
      const best = combinedScore(extremePaper(w, "best"), w);
      const worst = combinedScore(extremePaper(w, "worst"), w);
      expect(overallDots(worst, w)).toBe(1);
      expect(overallDots(best, w)).toBe(5);
    }
  });
  it("uses the official weights: 5 for a top paper, 1 for a poor one", () => {
    expect(overallDots(combinedScore(judged(5, 5, 1, 1)))).toBe(5);
    expect(overallDots(combinedScore(judged(1, 1, 5, 5)))).toBe(1);
    expect(overallDots(combinedScore(judged(3, 3, 3, 3)))).toBe(3);
  });
  it("never gives fewer dots for a higher combined score", () => {
    for (const w of [official, ...corners]) {
      let last = 0;
      for (let c = -40; c <= 60; c += 0.25) {
        const dots = overallDots(c, w);
        expect(dots).toBeGreaterThanOrEqual(last);
        expect(Number.isInteger(dots) && dots >= 1 && dots <= 5).toBe(true);
        last = dots;
      }
    }
  });
  it("clamps scores outside the range and copes with zero weights", () => {
    expect(overallDots(1000)).toBe(5);
    expect(overallDots(-1000)).toBe(1);
    expect(overallDots(7, { opportunity: 0, commercial: 0, difficulty: 0, barriers: 0 })).toBe(1);
  });
  it("labels the dots for screen readers", () => {
    expect(overallLabel(4)).toBe("4 out of 5");
    expect(overallLabel(1)).toBe("1 out of 5");
  });
});
