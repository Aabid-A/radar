import { judgePapers } from "@/judge/judge";
import type { ModelAdapter } from "@/judge/model";
import type { EvalPaper } from "./eval-set";
import { measureRun, summarize, type EvalSummary } from "./metrics";

/** Score the eval set `runs` times and measure each run against the owner's opportunity ratings. */
export async function runEval(model: ModelAdapter, set: EvalPaper[], runs: number): Promise<EvalSummary> {
  if (set.length < 2) throw new Error("the eval set needs at least 2 rated papers");
  const owner = new Map(set.map((p) => [p.id, p.opportunity]));
  const results = [];
  for (let i = 0; i < runs; i++) {
    const judged = await judgePapers(model, set, set.length);
    results.push(measureRun(new Map([...judged].map(([id, j]) => [id, j.opportunity])), owner));
  }
  return summarize(results, set.length);
}
