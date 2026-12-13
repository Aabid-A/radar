import { FAILURES_IN_A_ROW, isQuotaError } from "@/jobs/judge-papers";
import { buildPrompt, JUDGED_SCHEMA, parseJudged, type Judged } from "@/judge/judge";
import { ModelSetupError, type JsonSchema, type ModelAdapter } from "@/judge/model";
import type { EvalPaper } from "../eval-set";
import type { Comparison } from "./compare";
import { buildFinerPrompt, FINER_SCHEMA, parseFiner } from "./finer-judge";
import type { SavedReplies } from "./saved-replies";

type Ask = { label: string; prompt: string; schema: JsonSchema; parse: (text: string) => Judged };

const currentAsk = (p: EvalPaper): Ask => ({ label: `${p.id} (1-5)`, prompt: buildPrompt(p), schema: JUDGED_SCHEMA, parse: parseJudged });
const finerAsk = (p: EvalPaper): Ask => ({ label: `${p.id} (1-10)`, prompt: buildFinerPrompt(p), schema: FINER_SCHEMA, parse: parseFiner });

export type TrialResult =
  | { done: true; papers: Comparison[]; calls: number }
  | { done: false; reason: "quota" | "failed replies"; missing: number };

/**
 * Judge each paper with the live prompt and with the trial prompt, one call each, using saved replies first.
 * A spent quota ends the run cleanly. A reply that fails its check is skipped and asked again next run;
 * several failures in a row, or a missing credential, fail the run.
 */
export async function runTrial(deps: {
  model: ModelAdapter;
  set: EvalPaper[];
  replies: SavedReplies;
  log: (line: string) => void;
}): Promise<TrialResult> {
  const { model, set, replies, log } = deps;
  const asks = set.flatMap((p) => [currentAsk(p), finerAsk(p)]);
  const missing = () => asks.filter((a) => replies.get(a.prompt) === undefined);
  const todo = missing();
  log(`${set.length} papers, judged twice: ${asks.length} model calls. ${asks.length - todo.length} already saved, so this run makes ${todo.length}.`);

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

  // saved replies come from a file, so check them again
  const judged = (a: Ask) => a.parse(replies.get(a.prompt)!);
  return {
    done: true,
    papers: set.map((p) => ({ id: p.id, title: p.title, owner: p.opportunity, current: judged(currentAsk(p)), finer: judged(finerAsk(p)) })),
    calls: asks.reduce((sum, a) => sum + replies.calls(a.prompt), 0),
  };
}
