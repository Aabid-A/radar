import { describe, expect, it } from "vitest";
import { createBreakdownMaker } from "@/learn/breakdown-maker";
import { explainPaper } from "@/learn/explain";
import { scriptedModel } from "@/learn/fixture";
import type { Breakdown, StoredBreakdown } from "@/learn/types";
import type { Store } from "@/store";
import { keyTermsView } from "./key-terms";

const breakdown = (keyTerms: Breakdown["keyTerms"]): StoredBreakdown => ({
  paperId: "cs/0501001",
  pages: 3,
  madeAt: "2026-12-13T08:00:00.000Z",
  breakdown: { problem: "", keyIdea: "", steps: [], results: "", whyItMatters: "", keyTerms, questions: [] },
});

describe("keyTermsView", () => {
  it("links each term into the reader at the page the paper uses it", () => {
    const view = keyTermsView(
      "cs/0501001",
      breakdown([
        { term: "Verifier", explanation: "A model that checks an answer. It scores instead of writing.", place: { page: 2, quote: "The verifier ranks plans." } },
        { term: "Plan", explanation: "A list of steps. Written before acting.", place: null },
      ]),
      { status: "none" },
    );
    expect(view).toEqual({
      kind: "terms",
      terms: [
        { term: "Verifier", explanation: "A model that checks an answer. It scores instead of writing.", href: "/read/cs/0501001?page=2", page: 2 },
        // its quote wasn't found, so it opens the paper at the start rather than at a guessed page
        { term: "Plan", explanation: "A list of steps. Written before acting.", href: "/read/cs/0501001", page: null },
      ],
    });
  });

  it("shows no section for a breakdown without terms, rather than an empty heading", () => {
    expect(keyTermsView("2412.01234", breakdown([]), { status: "none" })).toBeUndefined();
  });

  it("says the terms are being made while the breakdown is made", () => {
    const view = keyTermsView("2412.01234", undefined, { status: "making" });
    expect(view).toEqual({ kind: "note", text: expect.stringContaining("making this paper's key terms now") });
  });

  it("says they are being made, and how to get them sooner, before anything has started", () => {
    const view = keyTermsView("2412.01234", undefined, { status: "none" });
    expect(view).toEqual({ kind: "note", text: expect.stringContaining("being made") });
    expect(view?.kind === "note" && view.text).toContain("Open the PDF");
  });

  it("doesn't promise the morning update for a paper the update has stopped trying", () => {
    const view = keyTermsView("2412.01234", undefined, { status: "none" }, 3);
    expect(view).toEqual({ kind: "note", text: expect.stringContaining("skips it") });
    expect(view?.kind === "note" && view.text).not.toContain("next morning update");
    // below the limit the update still tries
    expect(keyTermsView("2412.01234", undefined, { status: "none" }, 2)).toEqual({ kind: "note", text: expect.stringContaining("next morning update") });
  });

  it("passes on why the last try failed", () => {
    const view = keyTermsView("2412.01234", undefined, { status: "failed", why: "Gemini's quota is used up for now. The morning update will make it." });
    expect(view).toEqual({ kind: "note", text: "The key terms aren't ready. Gemini's quota is used up for now. The morning update will make it." });
  });

  it("shows no section when arXiv has no PDF for the paper, as the maker reports it", async () => {
    const model = scriptedModel(new Error("never called"));
    const store = { getBreakdown: async () => undefined } as unknown as Store;
    const maker = createBreakdownMaker({
      explain: (paper) => explainPaper({ model, store, pdfs: { get: async () => ({ missing: "not-at-source" }) } }, paper),
    });
    maker.start({ id: "2412.01234", title: "A paper", pdfUrl: null });
    await maker.settled("2412.01234");
    expect(maker.status("2412.01234").status).toBe("failed");
    expect(keyTermsView("2412.01234", undefined, maker.status("2412.01234"))).toBeUndefined();
    expect(model.calls()).toBe(0);
  });
});
