import { FAILURES_IN_A_ROW, isQuotaError } from "@/jobs/judge-papers";
import { buildPrompt, JUDGED_SCHEMA, parseJudged, type Judged, type JudgeInput } from "@/judge/judge";
import { ModelSetupError, type JsonSchema, type ModelAdapter } from "@/judge/model";
import type { Item } from "@/store/types";
import type { EvalPaper } from "../eval-set";
import type { Comparison, ScaleComparison } from "./compare";
import { buildFinerPrompt, FINER_SCHEMA, parseFiner } from "./finer-judge";
import type { SavedReplies } from "./saved-replies";

type Ask = { label: string; prompt: string; schema: JsonSchema; parse: (text: string) => Judged };

const currentAsk = (p: EvalPaper): Ask => ({ label: `${p.id} (1-5)`, prompt: buildPrompt(p), schema: JUDGED_SCHEMA, parse: parseJudged });
const finerAsk = (p: JudgeInput): Ask => ({ label: `${p.id} (1-10)`, prompt: buildFinerPrompt(p), schema: FINER_SCHEMA, parse: parseFiner });

type Deps = { model: ModelAdapter; replies: SavedReplies; log: (line: string) => void };

type Stopped = { done: false; reason: "quota" | "failed replies"; missing: number };

export type TrialResult = { done: true; papers: Comparison[]; calls: number } | Stopped;
export type SampleResult = { done: true; papers: ScaleComparison[]; calls: number } | Stopped;

/**
 * Ask every prompt once, using saved replies first. A spent quota ends the run cleanly. A reply that
 * fails its check is skipped and asked again next run; several failures in a row, or a missing
 * credential, fail the run. When all are answered, gives the checked scores in the order of `asks`.
 */
async function askAll(deps: Deps, asks: Ask[], what: string): Promise<{ done: true; judged: Judged[]; calls: number } | Stopped> {
  const { model, replies, log } = deps;
  const missing = () => asks.filter((a) => replies.get(a.prompt) === undefined);
  const todo = missing();
  log(`${what}: ${asks.length} model calls. ${asks.length - todo.length} already saved, so this run makes ${todo.length}.`);

  let inARow = 0;
  for (const [i, ask] of todo.entries()) {
    let answered = false;
    try {
      const reply = await model.generateJson(ask.prompt, ask.schema);
      answered = true;
      ask.parse(reply);
      replies.add(ask.prompt, reply);
      inARow = 0;
      log(`${i + 1}/${todo.length} ${ask.label}`);
    } catch (e) {
      if (isQuotaError(e)) return { done: false, reason: "quota", missing: missing().length };
      if (answered) replies.add(ask.prompt);
      if (e instanceof ModelSetupError || ++inARow >= FAILURES_IN_A_ROW) throw e;
      log(`${i + 1}/${todo.length} ${ask.label} skipped: ${e instanceof Error ? e.message : "model call failed"}`);
    }
  }
  const left = missing().length;
  if (left > 0) return { done: false, reason: "failed replies", missing: left };
  return {
    done: true,
    // saved replies come from a file, so check them again
    judged: asks.map((a) => a.parse(replies.get(a.prompt)!)),
    calls: asks.reduce((sum, a) => sum + replies.calls(a.prompt), 0),
  };
}

/** The eval papers, each judged with the live prompt and with the trial prompt. */
export async function runTrial(deps: Deps & { set: EvalPaper[] }): Promise<TrialResult> {
  const { set } = deps;
  const result = await askAll(deps, set.flatMap((p) => [currentAsk(p), finerAsk(p)]), `${set.length} papers, judged twice`);
  if (!result.done) return result;
  return {
    done: true,
    papers: set.map((p, i) => ({ id: p.id, title: p.title, owner: p.opportunity, current: result.judged[2 * i]!, finer: result.judged[2 * i + 1]! })),
    calls: result.calls,
  };
}

/** Stored items, judged again with the trial prompt only. Their current scores come from the store. */
export async function runSampleTrial(deps: Deps & { items: Item[] }): Promise<SampleResult> {
  const { items } = deps;
  const result = await askAll(deps, items.map((i) => finerAsk(i.paper)), `${items.length} stored papers, judged with the trial prompt`);
  if (!result.done) return result;
  return { done: true, papers: items.map((item, i) => ({ item, finer: result.judged[i]! })), calls: result.calls };
}
