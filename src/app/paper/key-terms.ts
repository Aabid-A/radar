import type { MakingStatus } from "@/learn/breakdown-maker";
import type { StoredBreakdown } from "@/learn/types";
import { readPagePath, readPath } from "./path";

/** One key term as the paper page shows it: a link into the reader at the page the paper uses it. */
export type KeyTermLink = { term: string; explanation: string; href: string; page: number | null };

/**
 * What the paper page's key-terms section shows (ADR 0014): the breakdown's terms, a note saying they are being made
 * or why they aren't, or nothing at all when arXiv has no PDF to make them from. Never an empty heading.
 */
export type KeyTermsView = { kind: "terms"; terms: KeyTermLink[] } | { kind: "note"; text: string } | undefined;

/**
 * The reason the breakdown maker gives when arXiv has no PDF for the paper (src/learn/explain.ts). Such a paper gets
 * no section; a test makes a breakdown for one so this can't drift from the maker's words.
 */
export const NO_PDF_WHY = "arXiv has no PDF for this paper.";

/** The section for a paper, from its stored breakdown or, with none, how making one stands. */
export function keyTermsView(paperId: string, stored: StoredBreakdown | undefined, making: MakingStatus): KeyTermsView {
  if (stored) {
    const terms = stored.breakdown.keyTerms.map(({ term, explanation, place }) => ({
      term,
      explanation,
      // a term whose quote wasn't found on its page still opens the paper, at its start
      href: place ? readPagePath(paperId, place.page) : readPath(paperId),
      page: place?.page ?? null,
    }));
    return terms.length > 0 ? { kind: "terms", terms } : undefined;
  }
  if (making.status === "making") return { kind: "note", text: "Radar is making this paper's key terms now. Reload in a minute to see them." };
  if (making.status === "failed") return making.why === NO_PDF_WHY ? undefined : { kind: "note", text: `The key terms aren't ready. ${making.why}` };
  return {
    kind: "note",
    text: "The key terms are being made with the paper's breakdown. Open the PDF to make them now, or they arrive with the next morning update.",
  };
}
