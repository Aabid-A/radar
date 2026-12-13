import { describe, expect, it } from "vitest";
import { cutText } from "./cut-text";

describe("cutText", () => {
  it("leaves text within the limit as it is", () => expect(cutText("Short note", 10)).toBe("Short note"));

  it("cuts longer text with an ellipsis, within the limit", () => expect(cutText("Attention is all you need", 13)).toBe("Attention is…"));

  it("never cuts a character in two", () => {
    const cut = cutText("ab😀😀😀", 4);
    expect(cut).toBe("ab…");
    expect(cut.isWellFormed()).toBe(true);
  });
});
