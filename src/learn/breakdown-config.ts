/**
 * Breakdowns (ADR 0014). Kept here rather than in src/config/, which the eval gate watches: nothing here changes how
 * papers are judged.
 */
export const BREAKDOWN_CONFIG = {
  /** Method steps in a breakdown: fewer than the least refuses the answer; past the most, the rest are left out. */
  minSteps: 3,
  maxSteps: 7,
  /** Key terms in a breakdown, kept as steps are. */
  minTerms: 3,
  maxTerms: 6,
  /** Sentences the prompt asks for in a key term's explanation. Asked for, not checked: style never refuses an answer. */
  minTermSentences: 2,
  maxTermSentences: 3,
  /** Review questions in a breakdown, each with its answer: fewer refuses the answer, more are left out. */
  questions: 3,
  /** Shortest quote that can point at a passage, in letters and digits; a shorter one could match almost anywhere. */
  minQuoteChars: 20,
  /**
   * Most characters of the paper's text sent, pages in order; pages past it are left out (usually references and
   * appendices). About 40,000 tokens, well under Gemini's per-minute limit on the free tier.
   */
  maxTextChars: 160_000,
  /** Times a paper's answers may fail the check, in the update, `explain:papers` or the reader, before the update leaves it alone. */
  maxFailures: 3,
  /** Papers the update gives breakdowns per run, best first, after judging and judging again. */
  maxPapersPerRun: 25,
} as const;
