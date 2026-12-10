import { describe, expect, it } from "vitest";
import { applyView, DEFAULT_VIEW, parseStoredView, parseView, serializeView, viewParams } from "./view";

const item = (rank: number, d: number, b: number) => ({ rank, judged: { opportunity: 3, commercial: 3, difficulty: d, barriers: b } as never });
const items = [item(1, 5, 4), item(2, 2, 2), item(3, 3, 1), item(4, 1, 5)];
const ranks = (xs: { rank: number }[]) => xs.map((x) => x.rank);

describe("applyView", () => {
  it("keeps the given order and hides nothing by default", () => {
    expect(ranks(applyView([...items].reverse(), DEFAULT_VIEW))).toEqual([4, 3, 2, 1]);
  });
  it("hides items above the difficulty and barriers limits", () => {
    expect(ranks(applyView(items, { ...DEFAULT_VIEW, maxDifficulty: 3 }))).toEqual([2, 3, 4]);
    expect(ranks(applyView(items, { ...DEFAULT_VIEW, maxBarriers: 2 }))).toEqual([2, 3]);
    expect(ranks(applyView(items, { maxDifficulty: 2, maxBarriers: 2 }))).toEqual([2]);
  });
  it("does not change the input", () => {
    const copy = [...items];
    applyView(items, { maxDifficulty: 2, maxBarriers: 5 });
    expect(items).toEqual(copy);
  });
});

describe("view parsing", () => {
  it("round-trips through the query string and leaves no-limit out", () => {
    const v = { maxDifficulty: 3, maxBarriers: 2 };
    expect(viewParams(v)).toEqual([["maxDifficulty", "3"], ["maxBarriers", "2"]]);
    expect(parseView(new URLSearchParams(viewParams(v)))).toEqual(v);
    expect(viewParams(DEFAULT_VIEW)).toEqual([]);
  });
  it("falls back to no limit on bad values", () => {
    expect(parseView(new URLSearchParams("maxDifficulty=9&maxBarriers=x"))).toEqual(DEFAULT_VIEW);
  });
  it("round-trips through storage, keeps limits from an old view with a sort, and survives corrupt data", () => {
    expect(parseStoredView(serializeView({ maxDifficulty: 4, maxBarriers: 1 }))).toEqual({ maxDifficulty: 4, maxBarriers: 1 });
    expect(parseStoredView('{"sort":"barriers","maxDifficulty":3,"maxBarriers":5}')).toEqual({ maxDifficulty: 3, maxBarriers: 5 });
    expect(parseStoredView("{nope")).toEqual(DEFAULT_VIEW);
    expect(parseStoredView("null")).toEqual(DEFAULT_VIEW);
    expect(parseStoredView(null)).toEqual(DEFAULT_VIEW);
  });
});
