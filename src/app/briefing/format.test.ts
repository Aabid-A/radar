import { describe, expect, it } from "vitest";
import { authorLine } from "./format";

describe("authorLine", () => {
  it("shows one or two authors in full", () => {
    expect(authorLine(["Ada"])).toBe("Ada");
    expect(authorLine(["Ada", "Bo"])).toBe("Ada, Bo");
  });
  it("shortens more than two to the first author and et al.", () => {
    expect(authorLine(["Ada", "Bo", "Cy"])).toBe("Ada et al.");
  });
  it("handles no authors", () => {
    expect(authorLine([])).toBe("");
  });
});
