import { describe, expect, it } from "vitest";
import { RANK_CONFIG } from "@/config/industries";
import type { Item } from "@/store/types";
import { mixToWeights } from "./mix";
import { buildMixMap, leaderFor } from "./mix-map";
import { rerank } from "./rank";

const item = (id: string, o: number, c: number, d: number, b: number, citations: number | null = null): Item => ({
  paper: {
    id, title: `Paper ${id}`, authors: ["A"], abstract: "x", categories: ["cs.RO"],
    publishedAt: "2026-12-09T10:00:00Z", updatedAt: "2026-12-09T10:00:00Z", absUrl: `https://arxiv.org/abs/${id}`, pdfUrl: null,
  },
  judged: { opportunity: o, opportunityReason: "", commercial: c, commercialReason: "", difficulty: d, difficultyReason: "", barriers: b, barriersReason: "" , scale: 5 as const},
  citationCount: citations, repos: [],
});

// One paper that wins each corner, a balanced one that wins the middle, and a twin of "bold" with more citations.
const pool = [
  item("bold", 5, 1, 5, 5), item("seller", 1, 5, 5, 5), item("easy", 1, 1, 1, 5), item("open", 1, 1, 5, 1),
  item("middle", 3, 3, 3, 3), item("bold-cited", 5, 1, 5, 5, 40),
];
const official = RANK_CONFIG.weights;
const weightsAt = (m: { x: number; y: number }) => mixToWeights(m, official);
const at = (x: number, y: number) => weightsAt({ x, y });

describe("mix map", () => {
  it("fills every reachable point with the paper ranked first there", () => {
    const map = buildMixMap(pool, weightsAt);
    // the run whose cell holds the point; edge points sit on the pad's edge, inside a half cell
    const covering = (x: number, y: number) =>
      map.runs.find((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h && (x < r.x + r.w || x === 100) && (y < r.y + r.h || y === 100))?.id;
    for (let y = 0; y <= 100; y++) {
      for (let x = 0; x <= 100; x++) expect(covering(x, y), `${x},${y}`).toBe(leaderFor(pool, at(x, y)).paper.id);
    }
  });

  it("keeps a small territory in the fill and tones but leaves it unlabelled", () => {
    // "edge" takes most of bold-cited's corner, leaving it a sliver under the label share
    const map = buildMixMap([...pool, item("edge", 5, 2, 5, 5, 0)], weightsAt);
    const area = map.runs.filter((r) => r.id === "bold-cited").reduce((s, r) => s + r.w * r.h, 0);
    expect(area).toBeGreaterThan(0);
    expect(area).toBeLessThan(0.03 * 100 * 100);
    expect(map.tones["bold-cited"]).toBeTypeOf("number");
    expect(map.territories.map((t) => t.id)).not.toContain("bold-cited");
  });

  it("names the same leader as the reader's ranking, ties included", () => {
    for (const [x, y] of [[0, 0], [100, 0], [0, 100], [100, 100], [50, 50], [43, 29], [10, 90]] as const) {
      expect(leaderFor(pool, at(x, y)).paper.id).toBe(rerank(pool, at(x, y), 1)[0]!.paper.id);
    }
    expect(leaderFor(pool, at(0, 0)).paper.id).toBe("bold-cited");
  });

  it("gives each corner to the paper strongest there and covers the whole pad", () => {
    const map = buildMixMap(pool, weightsAt);
    const covering = (x: number, y: number) => map.runs.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h)?.id;
    expect([covering(1, 1), covering(99, 1), covering(1, 99), covering(99, 99)]).toEqual(["bold-cited", "seller", "easy", "open"]);
    const area = map.runs.reduce((s, r) => s + r.w * r.h, 0);
    expect(area).toBeCloseTo(100 * 100, 6);
  });

  it("names big territories, gives neighbours different shades and draws borders between them", () => {
    const map = buildMixMap(pool, weightsAt);
    expect(map.territories.map((t) => t.id).sort()).toEqual(["bold-cited", "easy", "middle", "open", "seller"]);
    const tone = new Map(map.territories.map((t) => [t.id, t.tone]));
    expect(tone.get("bold-cited")).not.toBe(tone.get("seller"));
    expect(tone.get("easy")).not.toBe(tone.get("open"));
    for (const t of map.territories) {
      expect(t.x).toBeGreaterThan(0);
      expect(t.x).toBeLessThan(100);
      expect(t.y).toBeGreaterThan(0);
      expect(t.y).toBeLessThan(100);
    }
    expect(map.borders).toMatch(/^M[\d.]+ [\d.]+L/);
  });

  it("puts border points where the two papers really tie", () => {
    const map = buildMixMap(pool, weightsAt);
    const points = [...map.borders.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
    // Every border point sits where at least two papers are within a hair of the top score.
    for (const [x, y] of points.filter((_, k) => k % 7 === 0)) {
      const w = at(x, y);
      const scores = pool.map((p) => w.opportunity * p.judged.opportunity + w.commercial * p.judged.commercial + w.difficulty * p.judged.difficulty + w.barriers * p.judged.barriers);
      const top = Math.max(...scores);
      // twins tie everywhere, so count distinct judged profiles
      const close = new Set(pool.filter((_, k) => top - scores[k]! < 0.05).map((p) => JSON.stringify(p.judged)));
      expect(close.size).toBeGreaterThanOrEqual(2);
    }
  });

  it("treats scores equal but for rounding noise as a tie", () => {
    // 0.1 + 0.2 is not exactly 0.3: without a tolerance, rounding would pick the winner
    const w = { opportunity: 0.1 + 0.2, commercial: 0.3, difficulty: 0, barriers: 0 };
    const twins = [item("a", 2, 1, 3, 3), item("b", 1, 2, 3, 3, 5)];
    expect(leaderFor(twins, w).paper.id).toBe("b");
    expect(leaderFor([...twins].reverse(), w).paper.id).toBe("b");
    expect(rerank(twins, w, 2).map((i) => i.paper.id)).toEqual(["b", "a"]);
  });

  it("is empty for an empty briefing", () => {
    expect(buildMixMap([], weightsAt)).toEqual({ runs: [], borders: "", territories: [], tones: {} });
  });
});
