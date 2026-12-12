import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LEARN_CONFIG } from "@/config/industries";
import type { JsonSchema, ModelAdapter } from "@/judge/model";
import type { GraphPaper, OpenAlexClient } from "@/sources/openalex/client";
import type { Store } from "@/store";
import type { ReadingPath, ReadingStep } from "./types";

// Not `new URL(..., import.meta.url)`: the production build swaps that for a URL that readFileSync refuses.
const promptFile = (name: string) => readFileSync(join(process.cwd(), "src/learn/prompts", name), "utf8");

/** From the papers an item cites: the most cited, at most `max`, oldest first (foundations first). */
export function selectPathPapers(candidates: GraphPaper[], max: number = LEARN_CONFIG.maxPathPapers): GraphPaper[] {
  return [...candidates]
    .sort((a, b) => b.citationCount - a.citationCount || a.id.localeCompare(b.id))
    .slice(0, Math.max(0, max))
    .sort((a, b) => a.year - b.year || b.citationCount - a.citationCount || a.id.localeCompare(b.id));
}

export function buildStepPrompt(target: string, paper: GraphPaper): string {
  // one pass, so text filled in for one placeholder is never scanned for the others
  const values: Record<string, string> = {
    target,
    min: String(LEARN_CONFIG.minQuestions),
    max: String(LEARN_CONFIG.maxQuestions),
    title: paper.title,
    abstract: paper.abstract,
  };
  return promptFile("step.md").replace(/\{\{(\w+)\}\}/g, (m, key: string) => values[key] ?? m);
}

/** The reply's shape, for providers that can hold to it. `parseStep` is still the check. */
export const STEP_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    summary: { type: "string" },
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: { question: { type: "string" }, answer: { type: "string" } },
        required: ["question", "answer"],
        additionalProperties: false,
      },
    },
  },
  required: ["summary", "questions"],
  additionalProperties: false,
};

/** Check the model's reply against the schema. Anything else is an error, never stored. */
export function parseStep(text: string): Pick<ReadingStep, "summary" | "questions"> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("reading step output is not valid JSON");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("reading step output is not an object");
  const o = raw as Record<string, unknown>;
  if (typeof o.summary !== "string" || o.summary.trim() === "") throw new Error("reading step output: summary must be a non-empty string");
  const qs = o.questions;
  if (!Array.isArray(qs) || qs.length < LEARN_CONFIG.minQuestions || qs.length > LEARN_CONFIG.maxQuestions) {
    throw new Error(`reading step output: questions must be a list of ${LEARN_CONFIG.minQuestions} to ${LEARN_CONFIG.maxQuestions}`);
  }
  const questions = qs.map((q) => {
    const { question, answer } = (q ?? {}) as Record<string, unknown>;
    if (typeof question !== "string" || question.trim() === "" || typeof answer !== "string" || answer.trim() === "") {
      throw new Error("reading step output: each question needs a non-empty question and answer");
    }
    return { question: question.trim(), answer: answer.trim() };
  });
  return { summary: o.summary.trim(), questions };
}

/** A reason the reader can see: the message is written for them. Anything else is an internal failure. */
export class ReadingPathError extends Error {}

/** The reading path for an item. Built once from its citation graph, then served from the store with no API calls. */
export async function getReadingPath(deps: {
  store: Store;
  openAlex: Pick<OpenAlexClient, "fetchWorks">;
  model: ModelAdapter;
  paperId: string;
  maxPapers?: number;
}): Promise<ReadingPath> {
  const { store, openAlex, model, paperId } = deps;
  const cached = await store.getReadingPath(paperId);
  if (cached) return cached;

  const paper = (await store.listPapers()).find((p) => p.id === paperId);
  if (!paper) throw new ReadingPathError("We don't have that paper.");
  const enrichment = await store.getEnrichment(paperId);
  if (!enrichment?.citations) throw new ReadingPathError("We don't have this paper's citations yet, so there is no reading path. Citations are fetched daily; try again tomorrow.");

  const candidates = await openAlex.fetchWorks(enrichment.citations.cited.slice(0, LEARN_CONFIG.maxCandidates));
  const chosen = selectPathPapers(candidates, deps.maxPapers);
  if (chosen.length === 0) throw new ReadingPathError("None of the papers this one cites has an abstract we can read, so there is no reading path.");

  const path: ReadingPath = [];
  for (const c of chosen) {
    try {
      const step = parseStep(await model.generateJson(buildStepPrompt(paper.title, c), STEP_SCHEMA));
      path.push({ paperId: c.id, title: c.title, year: c.year, ...step });
    } catch (e) {
      // internal: model or schema failures are logged by the caller, never shown to the reader
      throw new Error(`reading path for ${paperId}, step ${c.id}: ${e instanceof Error ? e.message : "failed"}`, { cause: e });
    }
  }
  await store.saveReadingPath(paperId, path);
  return path;
}
