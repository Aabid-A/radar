import { describe, expect, it } from "vitest";
import { applyView, DEFAULT_VIEW, parseStoredView, parseView, serializeView, viewToQuery } from "./view";

const item = (rank: number, o: number, c: number, d: number, b: number) => ({
  rank,
  judged: { opportunity: o, commercial: c, difficulty: d, barriers: b } as never,
});
const items = [item(1, 3, 2, 5, 4), item(2, 5, 1, 2, 2), item(3, 5, 5, 3, 1), item(4, 1, 3, 1, 5)];
const ranks = (xs: { rank: number }[]) => xs.map((x) => x.rank);

describe("applyView", () => {
  it("keeps briefing order by default", () => {
    expect(ranks(applyView([...items].reverse(), DEFAULT_VIEW))).toEqual([1, 2, 3, 4]);
  });
  it("sorts opportunity and commercial highest first, ties by rank", () => {
    expect(ranks(applyView(items, { ...DEFAULT_VIEW, sort: "opportunity" }))).toEqual([2, 3, 1, 4]);
    expect(ranks(applyView(items, { ...DEFAULT_VIEW, sort: "commercial" }))).toEqual([3, 4, 1, 2]);
  });
  it("sorts difficulty and barriers lowest first", () => {
    expect(ranks(applyView(items, { ...DEFAULT_VIEW, sort: "difficulty" }))).toEqual([4, 2, 3, 1]);
    expect(ranks(applyView(items, { ...DEFAULT_VIEW, sort: "barriers" }))).toEqual([3, 2, 1, 4]);
  });
  it("hides items above the difficulty and barriers limits", () => {
    expect(ranks(applyView(items, { ...DEFAULT_VIEW, maxDifficulty: 3 }))).toEqual([2, 3, 4]);
    expect(ranks(applyView(items, { ...DEFAULT_VIEW, maxBarriers: 2 }))).toEqual([2, 3]);
    expect(ranks(applyView(items, { sort: "rank", maxDifficulty: 2, maxBarriers: 2 }))).toEqual([2]);
  });
  it("does not change the input", () => {
    const copy = [...items];
    applyView(items, { ...DEFAULT_VIEW, sort: "difficulty", maxDifficulty: 2 });
    expect(items).toEqual(copy);
  });
});

describe("view parsing", () => {
  it("round-trips through the query string", () => {
    const v = { sort: "barriers", maxDifficulty: 3, maxBarriers: 2 } as const;
    expect(viewToQuery(v)).toBe("sort=barriers&maxDifficulty=3&maxBarriers=2");
    expect(parseView(new URLSearchParams(viewToQuery(v)))).toEqual(v);
  });
  it("leaves the default view out of the URL", () => {
    expect(viewToQuery(DEFAULT_VIEW)).toBe("");
  });
  it("falls back to defaults on bad values", () => {
    expect(parseView(new URLSearchParams("sort=evil&maxDifficulty=9&maxBarriers=x"))).toEqual(DEFAULT_VIEW);
  });
  it("round-trips through storage and survives corrupt data", () => {
    const v = { sort: "commercial", maxDifficulty: 4, maxBarriers: 1 } as const;
    expect(parseStoredView(serializeView(v))).toEqual(v);
    expect(parseStoredView("{nope")).toEqual(DEFAULT_VIEW);
    expect(parseStoredView("null")).toEqual(DEFAULT_VIEW);
    expect(parseStoredView(null)).toEqual(DEFAULT_VIEW);
  });
});
