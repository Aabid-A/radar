import type { MakingStatus } from "@/learn/breakdown-maker";
import { BREAKDOWN_CONFIG } from "@/learn/breakdown-config";
import type { StoredBreakdown } from "@/learn/types";
import { readPagePath, readPath } from "./path";

/** One key term as the paper page shows it: a link into the reader at the page the paper uses it. */
export type KeyTermLink = { key: string; term: string; explanation: string; href: string; page: number | null };

/**
 * What the paper page's key-terms section shows (ADR 0014): the breakdown's terms, a note saying they are being made
 * or why they aren't, or nothing at all when arXiv has no PDF to make them from. Never an empty heading.
 */
export type KeyTermsView = { kind: "terms"; terms: KeyTermLink[] } | { kind: "note"; text: string } | undefined;

/**
 * The section for a paper, from its stored breakdown or, with none, how making one stands. `failures` counts the times its
 * answers failed the check: past BREAKDOWN_CONFIG.maxFailures the update leaves the paper alone, so the note doesn't promise it.
 * `noPdf` is a kept finding that there is no PDF to make one from, so it holds after a restart, when `making` knows nothing.
 */
export function keyTermsView(paperId: string, stored: StoredBreakdown | undefined, making: MakingStatus, failures = 0, noPdf = false): KeyTermsView {
  if (stored) {
    const terms = stored.breakdown.keyTerms.map(({ term, explanation, place }, i) => ({
      // by place in the list: the model may name a term twice
      key: String(i),
      term,
      explanation,
      // a term whose quote wasn't found on its page still opens the paper, at its start
      href: place ? readPagePath(paperId, place.page) : readPath(paperId),
      page: place?.page ?? null,
    }));
    return terms.length > 0 ? { kind: "terms", terms } : undefined;
  }
  if (noPdf || (making.status === "failed" && making.reason === "no-pdf")) return undefined;
  if (making.status === "making") return { kind: "note", text: "Radar is making this paper's key terms now. Reload in a minute to see them." };
  if (making.status === "failed") return { kind: "note", text: `The key terms aren't ready. ${making.why}` };
  if (failures >= BREAKDOWN_CONFIG.maxFailures) {
    return { kind: "note", text: "The key terms aren't ready: the model's answers for this paper didn't hold together, so the morning update skips it. Open the PDF to try once more." };
  }
  return {
    kind: "note",
    text: "The key terms are being made with the paper's breakdown. Open the PDF to make them now, or they arrive with the next morning update.",
  };
}
