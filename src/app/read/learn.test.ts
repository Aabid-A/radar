import { describe, expect, it } from "vitest";
import { GOOD_ANSWER } from "@/learn/fixture";
import { ASK_AGAIN_MS, breakdownState, glowAt, MAX_RETRIES, nextAsk, stepAfter } from "./learn";

const breakdown = { ...GOOD_ANSWER, steps: [], keyTerms: [] };

describe("what the Learn panel shows from /breakdown/<id>", () => {
  it("shows a ready breakdown and stops asking", () => {
    const s = breakdownState(200, { status: "ready", breakdown, pages: 3, madeAt: "2026-12-13T10:00:00Z" });
    expect(s).toEqual({ status: "ready", breakdown });
    expect(nextAsk(s, 0)).toBeUndefined();
  });

  it("keeps asking at the same pace while one is being made", () => {
    expect(nextAsk(breakdownState(200, { status: "making" }), 0)).toBe(ASK_AGAIN_MS);
  });

  it("says why one can't be made, and stops asking", () => {
    const s = breakdownState(200, { status: "failed", why: "Gemini's quota is used up for now." });
    expect(s).toEqual({ status: "failed", why: "Gemini's quota is used up for now." });
    expect(nextAsk(s, 0)).toBeUndefined();
    expect(nextAsk(breakdownState(200, { status: "none" }), 0)).toBeUndefined();
  });

  it("takes a 4xx as Radar turning the request away, and doesn't ask again", () => {
    for (const code of [403, 404]) {
      expect(breakdownState(code, undefined)).toEqual({ status: "refused" });
      expect(nextAsk(breakdownState(code, undefined), 1)).toBeUndefined();
    }
  });

  it("takes a 5xx, or a reply it can't read, as an error on Radar's side", () => {
    expect(breakdownState(500, undefined)).toEqual({ status: "error" });
    expect(breakdownState(503, undefined)).toEqual({ status: "error" });
    expect(breakdownState(200, { status: "ready" })).toEqual({ status: "error" });
    expect(breakdownState(200, "nonsense")).toEqual({ status: "error" });
    expect(breakdownState(200, { status: "failed" })).toEqual({ status: "error" });
  });

  it("after an error or Radar out of reach, waits twice as long each time and then stops", () => {
    for (const status of ["error", "unreachable"] as const) {
      const waits = Array.from({ length: MAX_RETRIES + 2 }, (_, i) => nextAsk({ status }, i + 1));
      expect(waits).toEqual([ASK_AGAIN_MS, 2 * ASK_AGAIN_MS, 4 * ASK_AGAIN_MS, 8 * ASK_AGAIN_MS, undefined, undefined]);
    }
  });
});

describe("walking through the method", () => {
  it("moves one step on and back, and stays within the steps", () => {
    expect(stepAfter(0, 1, 4)).toBe(1);
    expect(stepAfter(2, -1, 4)).toBe(1);
    expect(stepAfter(0, -1, 4)).toBe(0);
    expect(stepAfter(3, 1, 4)).toBe(3);
  });

  it("aims each glow with a new key, so the same step glows again when tapped again", () => {
    const place = { page: 2, quote: "Our method first samples candidate plans from the base model." };
    const first = glowAt(place, undefined);
    expect(first).toEqual({ ...place, key: 1 });
    expect(glowAt(place, first).key).toBe(2);
  });
});
