import { describe, expect, it } from "vitest";
import { passageIn } from "./find-passage";

/** The text a passage covers in the runs. */
const covered = (runs: string[], quote: string) => {
  const p = passageIn(runs, quote);
  if (!p) return undefined;
  const parts: string[] = [];
  for (let r = p.start.run; r <= p.end.run; r++) {
    parts.push(runs[r]!.slice(r === p.start.run ? p.start.offset : 0, r === p.end.run ? p.end.offset : undefined));
  }
  return parts.join("|");
};

describe("finding a breakdown's quote in the reader's text layer", () => {
  it("finds a quote inside one run of text", () => {
    const runs = ["Figure 2: The verifier ranks plans by their expected success. More text follows."];
    expect(covered(runs, "The verifier ranks plans by their expected success.")).toBe("The verifier ranks plans by their expected success.");
  });

  it("finds a quote across runs and a word split at a line's end", () => {
    const runs = ["Our method first samples candidate plans.", "Each plan is then scored by a learned veri-", "fier that checks every step.", "Next sentence."];
    expect(covered(runs, "Each plan is then scored by a learned verifier that checks every step.")).toBe(
      "Each plan is then scored by a learned veri-|fier that checks every step.",
    );
  });

  it("ignores case, spacing, punctuation and ligatures", () => {
    const runs = ["We ﬁnd that  SMALL models", "plan well, when trained."];
    expect(covered(runs, "we find that small models plan well")).toBe("We ﬁnd that  SMALL models|plan well");
  });

  it("finds a quote with math italic letters from the PDF, across runs", () => {
    const runs = ["Each document 𝐷", "𝑗 is split into chunks of equal length.", " Then they are ranked."];
    expect(covered(runs, "Each document 𝐷𝑗 is split into chunks of equal length.")).toBe("Each document 𝐷|𝑗 is split into chunks of equal length.");
  });

  it("ends in the run where the quote ends, taking nothing of the next", () => {
    const p = passageIn(["The best plan is executed.", "Results show a gain."], "The best plan is executed.");
    expect(p).toEqual({ start: { run: 0, offset: 0 }, end: { run: 0, offset: 26 } });
  });

  it("finds nothing for a quote the page doesn't hold, or one too short to point anywhere", () => {
    expect(passageIn(["Our method first samples candidate plans."], "A sentence that is not on this page at all.")).toBeUndefined();
    expect(passageIn(["Our method first samples candidate plans."], "Our method")).toBeUndefined();
  });
});
