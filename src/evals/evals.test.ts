import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "./csv";
import { buildEvalSet, capEvalSet } from "./eval-set";
import { gateThreshold, spearman, summarize, topK, topKOverlap } from "./metrics";
import { parseRatings } from "./ratings";
import { samplePapers, toRateCsv } from "./sample";
import type { Paper } from "@/sources/arxiv/types";

const paper = (id: string, category: string, day: number, abstract = "a"): Paper => ({
  id,
  title: `T ${id}`,
  authors: [],
  abstract,
  categories: [category],
  publishedAt: `2026-01-${String(day).padStart(2, "0")}T00:00:00Z`,
  updatedAt: `2026-01-${String(day).padStart(2, "0")}T00:00:00Z`,
  absUrl: `https://arxiv.org/abs/${id}`,
  pdfUrl: null,
});

describe("sampling", () => {
  const papers = [
    ...[1, 2, 3, 4, 5].map((d) => paper(`r${d}`, "cs.CR", d)),
    ...[1, 2, 3, 4, 5].map((d) => paper(`f${d}`, "q-fin.TR", d)),
    paper("ai1", "cs.MA", 1),
  ];

  it("spreads across industries, newest first", () => {
    const ids = samplePapers(papers, new Set(), 4).map((p) => p.id);
    expect(ids).toEqual(["ai1", "r5", "f5", "r4"]);
  });

  it("returns fewer when the store has fewer", () => {
    expect(samplePapers(papers, new Set(), 30)).toHaveLength(11);
  });

  it("skips papers already rated", () => {
    const ids = samplePapers(papers, new Set(["r5", "f5"]), 3).map((p) => p.id);
    expect(ids).not.toContain("r5");
    expect(ids).not.toContain("f5");
  });

  it("is repeatable", () => {
    expect(samplePapers(papers, new Set(), 6)).toEqual(samplePapers(papers, new Set(), 6));
  });
});

describe("csv", () => {
  it("round-trips quotes, commas and newlines", () => {
    const rows = [["id", "t"], ["1", 'a "b", c\nd']];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });

  it("writes the to-rate columns", () => {
    const [header, row] = parseCsv(toRateCsv([paper("x", "cs.CR", 1, "line one\nline two")]));
    expect(header).toEqual(["id", "title", "abstract", "link"]);
    expect(row).toEqual(["x", "T x", "line one line two", "https://arxiv.org/abs/x"]);
  });
});

describe("ratings", () => {
  const csv =
    "id,opportunity,difficulty,barriers,why\n" +
    '1,4,2,,"cheap, useful"\n2,,,,\n3,9,1,,bad score\n4,3,3,5,ok\n5,3,3,7,bad barriers\n';

  it("keeps only rated rows; barriers may be blank but not out of range", () => {
    expect(parseRatings(csv).map((r) => r.id)).toEqual(["1", "4"]);
    expect(parseRatings(csv)[0]).toMatchObject({ opportunity: 4, difficulty: 2, barriers: null, why: "cheap, useful" });
    expect(parseRatings(csv)[1]).toMatchObject({ barriers: 5 });
  });

  it("rejects a wrong header, including the old one without barriers", () => {
    expect(() => parseRatings("a,b\n1,2\n")).toThrow("header");
    expect(() => parseRatings("id,opportunity,difficulty,why\n1,4,2,x\n")).toThrow("barriers");
  });
});

describe("eval set", () => {
  const toRate = "id,title,abstract,link\na,Paper A,About A,https://x/a\nb,Paper B,About B,https://x/b\n";
  const ratings = "id,opportunity,difficulty,barriers,why\na,4,2,1,good\nb,,,,\n";
  const seeds =
    "id,title,abstract,link,opportunity,difficulty,barriers,why\n" +
    "s1,Seed,Seed text,https://x/s1,5,3,2,great\ns2,No abstract,,https://x/s2,5,3,2,skipped\n";

  it("puts rated seeds first, then rated samples with their text", () => {
    const set = buildEvalSet({ toRate, ratings, seeds });
    expect(set.map((p) => [p.id, p.source])).toEqual([["s1", "seed"], ["a", "sample"]]);
    expect(set[1]).toMatchObject({ title: "Paper A", abstract: "About A", opportunity: 4, barriers: 1 });
    expect(capEvalSet(set, 1).map((p) => p.id)).toEqual(["s1"]);
  });

  it("treats missing files as empty", () => {
    expect(buildEvalSet({ toRate: "", ratings: "", seeds: "" })).toEqual([]);
  });

  it("fails on a rated paper with no text, or one rated twice", () => {
    expect(() => buildEvalSet({ toRate: "", ratings, seeds: "" })).toThrow("no text");
    const dup = seeds.replace("s1,", "a,");
    expect(() => buildEvalSet({ toRate, ratings, seeds: dup })).toThrow("twice");
  });
});

describe("metrics", () => {
  const m = (o: Record<string, number>) => new Map(Object.entries(o));
  const owner = m({ a: 5, b: 4, c: 3, d: 2, e: 1, f: 1 });

  it("spearman is 1 for the same order, -1 for the reverse, and handles ties", () => {
    expect(spearman(m({ a: 9, b: 8, c: 7, d: 6, e: 5, f: 5 }), owner)).toBeCloseTo(1);
    expect(spearman(m({ a: 1, b: 2, c: 3, d: 4, e: 5, f: 5 }), owner)).toBeCloseTo(-1);
    expect(spearman(m({ a: 3, b: 3, c: 3, d: 3, e: 3, f: 3 }), owner)).toBe(0);
    expect(() => spearman(m({ a: 1 }), owner)).toThrow("did not score");
  });

  it("top-k includes ties at the cut-off; overlap divides by the larger set", () => {
    expect([...topK(m({ a: 5, b: 4, c: 4, d: 1 }), 2)].sort()).toEqual(["a", "b", "c"]);
    expect(topKOverlap(m({ a: 5, b: 4, c: 3, d: 2, e: 1, f: 0 }), owner, 5)).toBe(5 / 6);
    expect(topKOverlap(owner, owner, 5)).toBe(1);
  });

  it("summarizes runs as mean points with a sample-SD spread", () => {
    const s = summarize([{ spearman: 0.5, top5: 0.6 }, { spearman: 0.7, top5: 0.8 }, { spearman: 0.6, top5: 1 }], 30);
    expect(s.score).toBeCloseTo(60);
    expect(s.spread).toBeCloseTo(10);
    expect(s.top5).toBeCloseTo(0.8);
    expect(summarize([{ spearman: 0.5, top5: 1 }], 1).spread).toBe(0);
  });

  it("gate threshold is the multiplier times the larger spread, with a floor", () => {
    expect(gateThreshold(3, 5, 2, 1)).toBe(10);
    expect(gateThreshold(0, 0, 2, 1)).toBe(1);
  });
});
