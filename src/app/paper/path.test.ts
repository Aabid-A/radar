import { describe, expect, it } from "vitest";
import { idFromSegments, paperPath } from "./path";

describe("paperPath", () => {
  it("addresses a paper's page by its arXiv id, keeping an old-style id's slash", () => {
    expect(paperPath("2412.01234")).toBe("/paper/2412.01234");
    expect(paperPath("cs/0501001")).toBe("/paper/cs/0501001");
  });
});

describe("idFromSegments", () => {
  it("reads the id back from the catch-all segments, with the slash plain or escaped", () => {
    expect(idFromSegments(["2412.01234"])).toBe("2412.01234");
    expect(idFromSegments(["cs", "0501001"])).toBe("cs/0501001");
    expect(idFromSegments(["cs%2F0501001"])).toBe("cs/0501001");
    expect(idFromSegments(["100%"])).toBe("100%");
  });
});
