import type { ModelAdapter } from "@/judge/model";
import { pdfPageTexts } from "@/pdf/page-text";
import type { PdfResult } from "@/pdf/pdf-files";
import type { Paper } from "@/sources/arxiv/types";
import type { Store } from "@/store";
import { BreakdownRejected, makeBreakdown, quotesFound } from "./breakdown";
import type { Breakdown } from "./types";

/** How giving one paper its breakdown went, when no error was thrown. */
export type Explained =
  | { status: "made"; breakdown: Breakdown; pages: number; quotes: { found: number; of: number } }
  /** It had one already, so nothing was sent: a breakdown is made once. */
  | { status: "exists" }
  /** No call was made: there was no PDF, or no text in it. `why` is written for the reader; `reason` is for code. */
  | { status: "no-text"; reason: NoTextReason; why: string };

/**
 * Why there was nothing to send: arXiv has no PDF for the paper (or it isn't arXiv's, so Radar can't fetch one), arXiv
 * couldn't be reached, or the PDF couldn't be read or has no text.
 */
export type NoTextReason = "no-pdf" | "unreachable" | "unreadable";

export type ExplainDeps = {
  model: ModelAdapter;
  store: Store;
  /** Radar's PDFs: read from the laptop's copy, or fetched through the polite fetcher and kept (ADR 0012). */
  pdfs: { get(paper: Pick<Paper, "id" | "pdfUrl">): Promise<PdfResult | undefined> };
  /** The text of each page; PDF.js on the laptop unless a test gives its own. */
  readPages?: (pdf: Uint8Array) => Promise<string[]>;
};

/**
 * Give one paper its breakdown (ADR 0014): its PDF from Radar's copy (fetched and kept if there is none yet), the text of
 * each page, one model call (two if the first answer fails the schema), each quote checked against its page, then kept.
 * A paper that has a breakdown is never sent again. Model errors (quota, setup, a second bad answer) are thrown as they
 * are, for the caller to decide; a second bad answer is counted against the paper first.
 */
export async function explainPaper(deps: ExplainDeps, paper: Pick<Paper, "id" | "title" | "pdfUrl">): Promise<Explained> {
  if (await deps.store.getBreakdown(paper.id)) return { status: "exists" };
  const pdf = await deps.pdfs.get(paper);
  if (!pdf || ("missing" in pdf && pdf.missing === "not-at-source")) {
    // kept, so the paper page knows after a restart that no breakdown is coming
    await deps.store.recordNoPdf(paper.id);
    return { status: "no-text", reason: "no-pdf", why: pdf ? "arXiv has no PDF for this paper." : "Radar can only fetch arXiv's PDFs." };
  }
  if ("missing" in pdf) return { status: "no-text", reason: "unreachable", why: "Couldn't reach arXiv for the PDF; it will be tried again." };
  let pages: string[];
  try {
    pages = await (deps.readPages ?? pdfPageTexts)(pdf.pdf);
  } catch {
    return { status: "no-text", reason: "unreadable", why: "The PDF couldn't be read." };
  }
  if (!pages.some((p) => /[\p{L}\p{N}]/u.test(p))) return { status: "no-text", reason: "unreadable", why: "The PDF has no text to read (it may be scanned pages)." };
  let breakdown: Breakdown;
  try {
    breakdown = await makeBreakdown(deps.model, paper.title, pages);
  } catch (e) {
    // counted, so the update stops trying a paper the model can't explain (BREAKDOWN_CONFIG.maxFailures)
    if (e instanceof BreakdownRejected) await deps.store.recordBreakdownFailure(paper.id);
    throw e;
  }
  // made at the same time elsewhere (the update and the reader): the first one kept stays
  if (!(await deps.store.saveBreakdown(paper.id, breakdown, pages.length))) return { status: "exists" };
  return { status: "made", breakdown, pages: pages.length, quotes: quotesFound(breakdown) };
}
