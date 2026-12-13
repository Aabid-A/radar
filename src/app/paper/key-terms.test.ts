import { describe, expect, it } from "vitest";
import { createBreakdownMaker } from "@/learn/breakdown-maker";
import { explainPaper } from "@/learn/explain";
import { scriptedModel } from "@/learn/fixture";
import type { Breakdown, StoredBreakdown } from "@/learn/types";
import type { PdfResult } from "@/pdf/pdf-files";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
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
        { key: "0", term: "Verifier", explanation: "A model that checks an answer. It scores instead of writing.", href: "/read/cs/0501001?page=2", page: 2 },
        // its quote wasn't found, so it opens the paper at the start rather than at a guessed page
        { key: "1", term: "Plan", explanation: "A list of steps. Written before acting.", href: "/read/cs/0501001", page: null },
      ],
    });
  });

  it("keys terms by place, so a term the model names twice can't collide", () => {
    const twice = { term: "Plan", explanation: "A list of steps. Written first.", place: null };
    const view = keyTermsView("2412.01234", breakdown([twice, twice]), { status: "none" });
    expect(view?.kind === "terms" && view.terms.map((t) => t.key)).toEqual(["0", "1"]);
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
    const view = keyTermsView("2412.01234", undefined, { status: "failed", reason: "quota", why: "Gemini's quota is used up for now. The morning update will make it." });
    expect(view).toEqual({ kind: "note", text: "The key terms aren't ready. Gemini's quota is used up for now. The morning update will make it." });
  });

  it("shows no section for a paper known to have no PDF, even when the maker knows nothing of it", () => {
    expect(keyTermsView("2412.01234", undefined, { status: "none" }, 0, true)).toBeUndefined();
  });

  it("goes by the maker's reason, not its words", () => {
    expect(keyTermsView("2412.01234", undefined, { status: "failed", reason: "no-pdf", why: "Radar can only fetch arXiv's PDFs." })).toBeUndefined();
    // the same words with another reason still say what happened
    expect(keyTermsView("2412.01234", undefined, { status: "failed", reason: "unreachable", why: "arXiv has no PDF for this paper." })).toMatchObject({ kind: "note" });
  });

  const noPdfCases: [string, PdfResult | undefined][] = [
    ["arXiv has none", { missing: "not-at-source" }],
    ["it isn't arXiv's, so Radar can't fetch it", undefined],
  ];
  it.each(noPdfCases)("shows no section after a restart when %s", async (_, pdf) => {
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    const paper = { id: "2412.01234", title: "A paper", authors: [], abstract: "", categories: ["cs.SE"], publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: "", pdfUrl: null };
    await store.savePapers([paper]);
    const model = scriptedModel(new Error("never called"));
    const maker = createBreakdownMaker({ explain: (p) => explainPaper({ model, store, pdfs: { get: async () => pdf } }, p) });
    maker.start(paper);
    await maker.settled(paper.id);
    expect(maker.status(paper.id)).toMatchObject({ status: "failed", reason: "no-pdf" });
    expect(keyTermsView(paper.id, undefined, maker.status(paper.id))).toBeUndefined();
    expect(model.calls()).toBe(0);
    // a restart: a new maker knows nothing, the kept finding still holds
    const restarted = createBreakdownMaker({ explain: async () => ({ status: "exists" }) });
    expect(restarted.status(paper.id)).toEqual({ status: "none" });
    expect(keyTermsView(paper.id, undefined, restarted.status(paper.id), await store.getBreakdownFailures(paper.id), await store.hasNoPdf(paper.id))).toBeUndefined();
  });
});
