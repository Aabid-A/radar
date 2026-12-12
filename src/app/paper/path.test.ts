import { describe, expect, it } from "vitest";
import { paperPath } from "./path";

describe("paperPath", () => {
  it("addresses a paper's page by its arXiv id, escaping old-style ids", () => {
    expect(paperPath("2412.01234")).toBe("/paper/2412.01234");
    expect(paperPath("cs/0501001")).toBe("/paper/cs%2F0501001");
  });
});
