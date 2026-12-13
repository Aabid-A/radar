export type CheckQuestion = { question: string; answer: string };

/** One paper on a reading path, with what the reader needs to get through it. */
export type ReadingStep = {
  paperId: string;
  title: string;
  year: number;
  summary: string;
  questions: CheckQuestion[];
};

/** Steps ordered foundations first. */
export type ReadingPath = ReadingStep[];

/**
 * Where a step or key term comes from in the paper: a page of its PDF (1 is the first) and a sentence or caption on
 * that page, in the page's own words as the PDF's text gives them, so the reader can find that passage and glow it.
 */
export type Place = { page: number; quote: string };

/** One step of a paper's method, in plain words. `place` is null when the model's quote wasn't found on its page. */
export type BreakdownStep = { title: string; explanation: string; place: Place | null };

/** A term the paper assumes the reader knows, explained in two or three plain sentences, with where the paper uses it. */
export type KeyTerm = { term: string; explanation: string; place: Place | null };

/**
 * A judged paper explained (ADR 0014): what problem it solves, the key idea, the method as plain steps, what it found,
 * why it matters for a startup, the terms it assumes, and review questions. Made once per paper and kept.
 */
export type Breakdown = {
  problem: string;
  keyIdea: string;
  steps: BreakdownStep[];
  results: string;
  whyItMatters: string;
  keyTerms: KeyTerm[];
  questions: CheckQuestion[];
};

/** A stored breakdown, with when it was made and how many pages its PDF has. */
export type StoredBreakdown = { paperId: string; breakdown: Breakdown; pages: number; madeAt: string };
