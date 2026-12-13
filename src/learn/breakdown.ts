import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { JsonSchema, ModelAdapter } from "@/judge/model";
import { BREAKDOWN_CONFIG } from "./breakdown-config";
import { findQuote } from "./quotes";
import type { Breakdown, CheckQuestion, Place } from "./types";

// Not `new URL(..., import.meta.url)`: the production build swaps that for a URL that readFileSync refuses.
const promptFile = (name: string) => readFileSync(join(process.cwd(), "src/learn/prompts", name), "utf8");

/** The paper's pages as the prompt shows them, first page first, stopping before the page that would pass `maxChars`. */
export function pagesForPrompt(pages: readonly string[], maxChars: number = BREAKDOWN_CONFIG.maxTextChars): string {
  const parts: string[] = [];
  let used = 0;
  for (const [i, text] of pages.entries()) {
    const part = `=== Page ${i + 1} ===\n${text.trim()}`;
    if (used + part.length > maxChars && parts.length > 0) break;
    parts.push(part.slice(0, maxChars));
    used += part.length + 2;
  }
  return parts.join("\n\n");
}

export function buildBreakdownPrompt(title: string, pages: readonly string[]): string {
  const c = BREAKDOWN_CONFIG;
  // one pass, so text filled in for one placeholder is never scanned for the others
  const values: Record<string, string> = {
    minSteps: String(c.minSteps),
    maxSteps: String(c.maxSteps),
    minTerms: String(c.minTerms),
    maxTerms: String(c.maxTerms),
    minTermSentences: String(c.minTermSentences),
    maxTermSentences: String(c.maxTermSentences),
    questions: String(c.questions),
    title,
    pages: pagesForPrompt(pages),
  };
  return promptFile("breakdown.md").replace(/\{\{(\w+)\}\}/g, (m, key: string) => values[key] ?? m);
}

const text = { type: "string" };
const placed = (name: string) => ({
  type: "object",
  properties: { [name]: text, explanation: text, page: { type: "integer" }, quote: text },
  required: [name, "explanation", "page", "quote"],
  additionalProperties: false,
});

/** The reply's shape, for providers that can hold to it. `parseBreakdown` is still the check. */
export const BREAKDOWN_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    problem: text,
    keyIdea: text,
    steps: { type: "array", items: placed("title") },
    results: text,
    whyItMatters: text,
    keyTerms: { type: "array", items: placed("term") },
    questions: {
      type: "array",
      items: { type: "object", properties: { question: text, answer: text }, required: ["question", "answer"], additionalProperties: false },
    },
  },
  required: ["problem", "keyIdea", "steps", "results", "whyItMatters", "keyTerms", "questions"],
  additionalProperties: false,
};

/** What the model said, checked, before its quotes are looked for: each step and term still has the model's page and quote. */
type Said = Omit<Breakdown, "steps" | "keyTerms"> & {
  steps: { title: string; explanation: string; page: number; quote: string }[];
  keyTerms: { term: string; explanation: string; page: number; quote: string }[];
};

/** Abbreviations whose full stop doesn't end a sentence. */
const ABBREVIATIONS = /\b(e\.g|i\.e|etc|vs|et al|cf|approx|Fig|Eq|Sec|No|Dr|Mr|Ms)\./gi;

/** How many sentences a text has: a full stop, question or exclamation mark followed by a space or the end. */
export function countSentences(s: string): number {
  return s.replace(ABBREVIATIONS, "$1").split(/[.!?]+["')\]”’]*(?:\s+|$)/).filter((part) => /[\p{L}\p{N}]/u.test(part)).length;
}

class BadAnswer extends Error {}

function words(o: Record<string, unknown>, key: string, where: string): string {
  const v = o[key];
  if (typeof v !== "string" || v.trim() === "") throw new BadAnswer(`breakdown output: ${where}${key} must be a non-empty string`);
  return v.trim();
}

function list(o: Record<string, unknown>, key: string, min: number, max: number): Record<string, unknown>[] {
  const v = o[key];
  if (!Array.isArray(v) || v.length < min || v.length > max) {
    throw new BadAnswer(`breakdown output: ${key} must be a list of ${min === max ? min : `${min} to ${max}`}`);
  }
  return v.map((x, i) => {
    if (typeof x !== "object" || x === null || Array.isArray(x)) throw new BadAnswer(`breakdown output: ${key}[${i}] must be an object`);
    return x as Record<string, unknown>;
  });
}

function page(o: Record<string, unknown>, where: string): number {
  const v = o.page;
  if (typeof v !== "number" || !Number.isInteger(v)) throw new BadAnswer(`breakdown output: ${where}page must be a whole number`);
  return v;
}

/** Check the model's reply against the schema. Anything else is an error (a BadAnswer), never stored. */
export function parseBreakdown(reply: string): Said {
  let raw: unknown;
  try {
    raw = JSON.parse(reply);
  } catch {
    throw new BadAnswer("breakdown output is not valid JSON");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new BadAnswer("breakdown output is not an object");
  const o = raw as Record<string, unknown>;
  const c = BREAKDOWN_CONFIG;
  const steps = list(o, "steps", c.minSteps, c.maxSteps).map((s, i) => {
    const at = `steps[${i}].`;
    return { title: words(s, "title", at), explanation: words(s, "explanation", at), page: page(s, at), quote: words(s, "quote", at) };
  });
  const keyTerms = list(o, "keyTerms", c.minTerms, c.maxTerms).map((t, i) => {
    const at = `keyTerms[${i}].`;
    const explanation = words(t, "explanation", at);
    const n = countSentences(explanation);
    if (n < c.minTermSentences || n > c.maxTermSentences) {
      throw new BadAnswer(`breakdown output: ${at}explanation must be ${c.minTermSentences} or ${c.maxTermSentences} sentences, not ${n}`);
    }
    return { term: words(t, "term", at), explanation, page: page(t, at), quote: words(t, "quote", at) };
  });
  const questions: CheckQuestion[] = list(o, "questions", c.questions, c.questions).map((q, i) => ({
    question: words(q, "question", `questions[${i}].`),
    answer: words(q, "answer", `questions[${i}].`),
  }));
  return {
    problem: words(o, "problem", ""),
    keyIdea: words(o, "keyIdea", ""),
    steps,
    results: words(o, "results", ""),
    whyItMatters: words(o, "whyItMatters", ""),
    keyTerms,
    questions,
  };
}

/** The place a quote points at, in the page's own words, or null when that page doesn't hold it: never a guess. */
export function checkPlace(pages: readonly string[], pageNumber: number, quote: string): Place | null {
  const pageText = pages[pageNumber - 1];
  const found = pageText === undefined ? undefined : findQuote(pageText, quote);
  return found ? { page: pageNumber, quote: found } : null;
}

/** Each step's and term's quote checked against its page: found ones keep the page's own words, the rest lose their place. */
export function placeQuotes(said: Said, pages: readonly string[]): Breakdown {
  return {
    ...said,
    steps: said.steps.map(({ page: n, quote, ...s }) => ({ ...s, place: checkPlace(pages, n, quote) })),
    keyTerms: said.keyTerms.map(({ page: n, quote, ...t }) => ({ ...t, place: checkPlace(pages, n, quote) })),
  };
}

/** How many of a breakdown's steps and terms point at a passage of the paper, of how many there are. */
export function quotesFound(b: Breakdown): { found: number; of: number } {
  const all = [...b.steps, ...b.keyTerms];
  return { found: all.filter((x) => x.place).length, of: all.length };
}

/** The model's answer failed the schema twice: the paper is skipped this time and nothing is kept. */
export class BreakdownRejected extends Error {}

/**
 * A paper's breakdown from the text of its pages: one model call, and one more if the answer fails the schema. A
 * second bad answer throws BreakdownRejected. Quota, setup and other model errors are passed on as they are.
 */
export async function makeBreakdown(model: ModelAdapter, title: string, pages: readonly string[]): Promise<Breakdown> {
  const prompt = buildBreakdownPrompt(title, pages);
  let last: BadAnswer | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return placeQuotes(parseBreakdown(await model.generateJson(prompt, BREAKDOWN_SCHEMA)), pages);
    } catch (e) {
      if (!(e instanceof BadAnswer)) throw e;
      last = e;
    }
  }
  throw new BreakdownRejected(`two answers failed the schema; the last: ${last!.message}`);
}
