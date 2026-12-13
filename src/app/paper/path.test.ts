import { describe, expect, it } from "vitest";
import { idFromSegments, marksPath, pageFromQuery, paperPath, pdfPath, readPagePath, readPath } from "./path";

describe("paperPath", () => {
  it("addresses a paper's page by its arXiv id, keeping an old-style id's slash", () => {
    expect(paperPath("2412.01234")).toBe("/paper/2412.01234");
    expect(paperPath("cs/0501001")).toBe("/paper/cs/0501001");
  });

  it("addresses the reader, the PDF and the marks the same way", () => {
    expect(readPath("cs/0501001")).toBe("/read/cs/0501001");
    expect(pdfPath("2412.01234")).toBe("/pdf/2412.01234");
    expect(marksPath("2412.01234")).toBe("/marks/2412.01234");
  });

  it("opens the reader at one page", () => {
    expect(readPagePath("2412.01234", 3)).toBe("/read/2412.01234?page=3");
    expect(readPagePath("cs/0501001", 1)).toBe("/read/cs/0501001?page=1");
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

describe("opening the reader at a page", () => {
  it("reads ?page=N as a page number", () => {
    expect(pageFromQuery("5")).toBe(5);
    expect(pageFromQuery(["7", "8"])).toBe(7);
  });

  it("ignores anything that isn't a page", () => {
    for (const v of [undefined, "", "0", "-2", "2.5", "two"]) expect(pageFromQuery(v)).toBeUndefined();
  });
});
