import { readFileSync } from "node:fs";
import type { Judged, JudgeInput } from "@/judge/judge";
import type { JsonSchema } from "@/judge/model";

// The trial's own copies of the judge's prompt, schema and check, on a 1-10 scale. src/judge/ stays as it is.

export const AXES = ["opportunity", "commercial", "difficulty", "barriers"] as const;

const MAX_SCORE = 10;

const promptFile = (name: string) => readFileSync(new URL(`./prompts/${name}`, import.meta.url), "utf8");

export function buildFinerPrompt(paper: JudgeInput): string {
  // replacer functions, so "$&" in an abstract is not read as a pattern
  return promptFile("judge.md")
    .replace("{{rubric}}", () => promptFile("rubric.md").trim())
    .replace("{{title}}", () => paper.title)
    .replace("{{abstract}}", () => paper.abstract);
}

export const FINER_SCHEMA: JsonSchema = {
  type: "object",
  properties: Object.fromEntries(
    AXES.flatMap((axis) => [
      [axis, { type: "integer", enum: Array.from({ length: MAX_SCORE }, (_, i) => i + 1) }],
      [`${axis}Reason`, { type: "string" }],
    ]),
  ),
  required: AXES.flatMap((axis) => [axis, `${axis}Reason`]),
  additionalProperties: false,
};

/** Check the model's reply: four whole numbers from 1 to 10, each with a reason. Anything else is an error. */
export function parseFiner(text: string): Judged {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("trial output is not valid JSON");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("trial output is not an object");
  const o = raw as Record<string, unknown>;
  const out: Record<string, number | string> = {};
  for (const axis of AXES) {
    const score = o[axis];
    if (typeof score !== "number" || !Number.isInteger(score) || score < 1 || score > MAX_SCORE) {
      throw new Error(`trial output: ${axis} must be a whole number 1-${MAX_SCORE}`);
    }
    const reason = o[`${axis}Reason`];
    if (typeof reason !== "string" || reason.trim() === "") throw new Error(`trial output: ${axis}Reason must be a non-empty string`);
    out[axis] = score;
    out[`${axis}Reason`] = reason.trim();
  }
  return out as Judged;
}
