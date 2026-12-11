import { readFileSync } from "node:fs";
import { JUDGE_CONFIG } from "@/config/industries";
import type { JsonSchema, ModelAdapter } from "./model";

export type Judged = {
  opportunity: number;
  opportunityReason: string;
  commercial: number;
  commercialReason: string;
  difficulty: number;
  difficultyReason: string;
  barriers: number;
  barriersReason: string;
};

export type JudgeInput = { id: string; title: string; abstract: string };

const SCORES = ["opportunity", "commercial", "difficulty", "barriers"] as const;

const promptFile = (name: string) => readFileSync(new URL(`./prompts/${name}`, import.meta.url), "utf8");

/** The judge prompt: judge.md with rubric.md and the paper filled in. */
export function buildPrompt(paper: JudgeInput): string {
  // replacer functions, so "$&" in an abstract is not read as a pattern
  return promptFile("judge.md")
    .replace("{{rubric}}", () => promptFile("rubric.md").trim())
    .replace("{{title}}", () => paper.title)
    .replace("{{abstract}}", () => paper.abstract);
}

/** The reply's shape, for providers that can hold to it. `parseJudged` is still the check. */
export const JUDGED_SCHEMA: JsonSchema = {
  type: "object",
  properties: Object.fromEntries(
    SCORES.flatMap((key) => [
      [key, { type: "integer", enum: [1, 2, 3, 4, 5] }],
      [`${key}Reason`, { type: "string" }],
    ]),
  ),
  required: SCORES.flatMap((key) => [key, `${key}Reason`]),
  additionalProperties: false,
};

/** Check the model's reply against the schema. Anything else is an error, never passed on. */
export function parseJudged(text: string): Judged {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("judge output is not valid JSON");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("judge output is not an object");
  const o = raw as Record<string, unknown>;
  const out: Record<string, number | string> = {};
  for (const key of SCORES) {
    const score = o[key];
    if (typeof score !== "number" || !Number.isInteger(score) || score < 1 || score > 5) {
      throw new Error(`judge output: ${key} must be a whole number 1-5`);
    }
    const reason = o[`${key}Reason`];
    if (typeof reason !== "string" || reason.trim() === "") throw new Error(`judge output: ${key}Reason must be a non-empty string`);
    out[key] = score;
    out[`${key}Reason`] = reason.trim();
  }
  return out as Judged;
}

export async function judgePaper(model: ModelAdapter, paper: JudgeInput): Promise<Judged> {
  return parseJudged(await model.generateJson(buildPrompt(paper), JUDGED_SCHEMA));
}

/** Judge at most `max` papers (config by default), one at a time. Returns scores keyed by paper id. */
export async function judgePapers(
  model: ModelAdapter,
  papers: JudgeInput[],
  max: number = JUDGE_CONFIG.maxPapersPerRun,
): Promise<Map<string, Judged>> {
  const out = new Map<string, Judged>();
  for (const p of papers.slice(0, Math.max(0, max))) {
    try {
      out.set(p.id, await judgePaper(model, p));
    } catch (e) {
      throw new Error(`paper ${p.id}: ${e instanceof Error ? e.message : "judge failed"}`);
    }
  }
  return out;
}
