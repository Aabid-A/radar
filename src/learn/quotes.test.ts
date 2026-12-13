import { describe, expect, it } from "vitest";
import { findQuote } from "./quotes";

const page = "Intro text here.\nOur method first samples candidate plans from the base\nmodel. Each plan is then scored by a learned veri-\nfier that checks every step.\nFigure 2: The eﬃcient veriﬁer ranks plans by their expected success.\n";

describe("finding a quote on its page", () => {
  it("finds an exact sentence and gives it back in the page's own words", () => {
    expect(findQuote("A sentence. Our method samples plans from the model. Next one.", "Our method samples plans from the model.")).toBe(
      "Our method samples plans from the model.",
    );
  });

  it("finds a sentence across a line break", () => {
    expect(findQuote(page, "Our method first samples candidate plans from the base model.")).toBe("Our method first samples candidate plans from the base model.");
  });

  it("finds a word split by a hyphen at a line's end", () => {
    expect(findQuote(page, "Each plan is then scored by a learned verifier that checks every step.")).toBe(
      "Each plan is then scored by a learned veri- fier that checks every step.",
    );
  });

  it("matches ligatures in the PDF's text with plain letters in the quote", () => {
    expect(findQuote(page, "Figure 2: The efficient verifier ranks plans by their expected success.")).toBe(
      "Figure 2: The eﬃcient veriﬁer ranks plans by their expected success.",
    );
  });

  it("ignores curly quotes, dashes, case and spacing differences", () => {
    expect(findQuote("It’s a “fast” model—really fast.", "It's a \"FAST\" model - really fast.")).toBe("It’s a “fast” model—really fast.");
  });

  it("finds nothing when the page doesn't hold the quote", () => {
    expect(findQuote(page, "Our method first samples candidate plans from a larger model.")).toBeUndefined();
    expect(findQuote(page, "A sentence that is on no page of this paper at all.")).toBeUndefined();
  });

  it("never counts a quote too short to point at a passage", () => {
    expect(findQuote(page, "Our method")).toBeUndefined();
    expect(findQuote(page, "   ")).toBeUndefined();
  });

  it("keeps its place after a letter outside the basic plane, like a math italic", () => {
    expect(findQuote("\u{20000} The verifier ranks plans by their expected success.", "The verifier ranks plans by their expected success.")).toBe(
      "The verifier ranks plans by their expected success.",
    );
    expect(findQuote("Let 𝐷𝑗 be the set the verifier ranks plans by.", "the set the verifier ranks plans by")).toBe("the set the verifier ranks plans by.");
    expect(findQuote("Let 𝐷𝑗 be the set the verifier ranks.", "Let 𝐷𝑗 be the set the verifier ranks.")).toBe("Let 𝐷𝑗 be the set the verifier ranks.");
  });
});
