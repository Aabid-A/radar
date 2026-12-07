import { describe, expect, it } from "vitest";
import { parseCsv, toCsv } from "./csv";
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
    ...[1, 2, 3, 4, 5].map((d) => paper(`r${d}`, "cs.RO", d)),
    ...[1, 2, 3, 4, 5].map((d) => paper(`f${d}`, "q-fin.TR", d)),
    paper("ai1", "cs.AI", 1),
  ];

  it("spreads across industries, newest first", () => {
    const ids = samplePapers(papers, new Set(), 4).map((p) => p.id);
    expect(ids).toEqual(["r5", "f5", "ai1", "r4"]);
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
    const [header, row] = parseCsv(toRateCsv([paper("x", "cs.RO", 1, "line one\nline two")]));
    expect(header).toEqual(["id", "title", "abstract", "link"]);
    expect(row).toEqual(["x", "T x", "line one line two", "https://arxiv.org/abs/x"]);
  });
});

describe("ratings", () => {
  const csv = "id,opportunity,difficulty,why\n1,4,2,\"cheap, useful\"\n2,,,\n3,9,1,bad score\n4,3,3,ok\n";

  it("keeps only fully rated rows", () => {
    expect(parseRatings(csv).map((r) => r.id)).toEqual(["1", "4"]);
    expect(parseRatings(csv)[0]).toMatchObject({ opportunity: 4, difficulty: 2, why: "cheap, useful" });
  });

  it("rejects a wrong header", () => {
    expect(() => parseRatings("a,b\n1,2\n")).toThrow("header");
  });
});
