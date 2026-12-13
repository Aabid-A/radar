import { describe, expect, it } from "vitest";
import { GOOD_ANSWER } from "@/learn/fixture";
import { asksAgain, breakdownState, pointAt, startPage, stepAfter } from "./learn";

const breakdown = { ...GOOD_ANSWER, steps: [], keyTerms: [] };

describe("what the Learn panel shows from /breakdown/<id>", () => {
  it("shows a ready breakdown and stops asking", () => {
    const s = breakdownState(true, { status: "ready", breakdown, pages: 3, madeAt: "2026-12-13T10:00:00Z" });
    expect(s).toEqual({ status: "ready", breakdown });
    expect(asksAgain(s)).toBe(false);
  });

  it("keeps asking while one is being made, or Radar can't be reached", () => {
    expect(asksAgain(breakdownState(true, { status: "making" }))).toBe(true);
    expect(breakdownState(false, undefined)).toEqual({ status: "unreachable" });
    expect(asksAgain(breakdownState(false, undefined))).toBe(true);
  });

  it("says why one can't be made, and stops asking", () => {
    const s = breakdownState(true, { status: "failed", why: "Gemini's quota is used up for now." });
    expect(s).toEqual({ status: "failed", why: "Gemini's quota is used up for now." });
    expect(asksAgain(s)).toBe(false);
    expect(asksAgain(breakdownState(true, { status: "none" }))).toBe(false);
  });

  it("takes a reply it can't read as Radar out of reach", () => {
    expect(breakdownState(true, { status: "ready" })).toEqual({ status: "unreachable" });
    expect(breakdownState(true, "nonsense")).toEqual({ status: "unreachable" });
    expect(breakdownState(true, { status: "failed" })).toEqual({ status: "unreachable" });
  });
});

describe("walking through the method", () => {
  it("moves one step on and back, and stays within the steps", () => {
    expect(stepAfter(0, 1, 4)).toBe(1);
    expect(stepAfter(2, -1, 4)).toBe(1);
    expect(stepAfter(0, -1, 4)).toBe(0);
    expect(stepAfter(3, 1, 4)).toBe(3);
  });

  it("points at each step's place with a new key, so the same step glows again when tapped again", () => {
    const place = { page: 2, quote: "Our method first samples candidate plans from the base model." };
    const first = pointAt(place, undefined);
    expect(first).toEqual({ ...place, key: 1 });
    expect(pointAt(place, first).key).toBe(2);
  });
});

describe("opening the reader at a page", () => {
  it("reads ?page=N as a page number", () => {
    expect(startPage("5")).toBe(5);
    expect(startPage(["7", "8"])).toBe(7);
  });

  it("ignores anything that isn't a page", () => {
    for (const v of [undefined, "", "0", "-2", "2.5", "two"]) expect(startPage(v)).toBeUndefined();
  });
});
