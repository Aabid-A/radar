import { describe, expect, it } from "vitest";
import { parseWeights, sameWeights } from "./weights";

const w = { opportunity: 3, commercial: 2, difficulty: -1, barriers: -1 };

describe("parseWeights", () => {
  it("reads a valid set", () => expect(parseWeights(JSON.stringify(w))).toEqual(w));
  it.each([null, "", "nope", "[]", "null", JSON.stringify({ ...w, barriers: 9 }), JSON.stringify({ ...w, barriers: "1" }), JSON.stringify({ opportunity: 1 })])(
    "rejects %s",
    (raw) => expect(parseWeights(raw)).toBeUndefined(),
  );
  it("compares sets", () => {
    expect(sameWeights(w, { ...w })).toBe(true);
    expect(sameWeights(w, { ...w, commercial: 0 })).toBe(false);
  });
});
