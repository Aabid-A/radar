import type { ModelAdapter } from "@/judge/model";
import type { Paper } from "@/sources/arxiv/types";
import type { Judged } from "@/store/types";
import type { Breakdown } from "./types";

/** The text of a short paper's three pages, as PDF.js would give it, for tests. */
export const PAGES = [
  "Teaching Small Models to Plan\nWe study how a small language model can plan multi-step tasks.",
  "Our method first samples candidate plans from the base model.\nEach plan is then scored by a learned veri-\nfier that checks every step.\nFigure 2: The verifier ranks plans by their expected success.",
  "The best plan is executed and its result is fed back as new training data.\nResults show a 12% gain over the base model on long tasks.",
];

/** A good answer for PAGES: two quotes found on their pages, one on the wrong page, one too short to count. */
export const GOOD_ANSWER = {
  problem: "Small models fail at long tasks. They can't plan ahead.",
  keyIdea: "Sample many plans and let a verifier pick the best.",
  steps: [
    { title: "Sample plans", explanation: "The base model writes several plans.", page: 2, quote: "Our method first samples candidate plans from the base model." },
    { title: "Score plans", explanation: "A verifier scores each plan.", page: 2, quote: "Each plan is then scored by a learned verifier that checks every step." },
    { title: "Learn from results", explanation: "The winning plan becomes training data.", page: 2, quote: "The best plan is executed and its result is fed back as new training data." },
  ],
  results: "A 12% gain on long tasks.",
  whyItMatters: "Cheap models can handle agent tasks. That cuts serving costs.",
  keyTerms: [
    { term: "Verifier", explanation: "A model that checks an answer. It gives a score instead of writing text.", page: 2, quote: "Figure 2: The verifier ranks plans by their expected success." },
    { term: "Base model", explanation: "The model before any extra training. Everything else builds on it.", page: 1, quote: "We study" },
    { term: "Plan", explanation: "A list of steps toward a goal. The model writes it before acting.", page: 1, quote: "We study how a small language model can plan multi-step tasks." },
  ],
  questions: [
    { question: "What picks the plan?", answer: "A learned verifier." },
    { question: "What happens to the winning plan's result?", answer: "It becomes training data." },
    { question: "How much did long tasks improve?", answer: "By 12%." },
  ],
};

/** A model that gives these replies in turn (an Error is thrown), counting its calls. */
export function scriptedModel(...replies: (string | Error)[]): ModelAdapter & { calls: () => number } {
  let n = 0;
  return {
    generateJson: async () => {
      const r = replies[Math.min(n++, replies.length - 1)]!;
      if (r instanceof Error) throw r;
      return r;
    },
    calls: () => n,
  };
}

/** A paper for store tests, titled "Paper <id>". */
export const fixturePaper = (id: string): Paper => ({
  id,
  title: `Paper ${id}`,
  authors: [],
  abstract: "",
  categories: ["cs.CR"],
  publishedAt: "2026-12-01T00:00:00Z",
  updatedAt: "2026-12-01T00:00:00Z",
  absUrl: id,
  pdfUrl: null,
});

/** Middling scores, so a fixturePaper counts as judged. */
export const JUDGED: Judged = { scale: 10, opportunity: 5, opportunityReason: "", commercial: 5, commercialReason: "", difficulty: 5, difficultyReason: "", barriers: 5, barriersReason: "" };

/** A stored breakdown with GOOD_ANSWER's three review questions and nothing else. */
export const BREAKDOWN: Breakdown = { problem: "", keyIdea: "", steps: [], results: "", whyItMatters: "", keyTerms: [], questions: GOOD_ANSWER.questions };
