import { writeFileSync } from "node:fs";
import { capEvalSet, loadEvalSet } from "@/evals/eval-set";
import { runEval } from "@/evals/run-eval";
import { geminiAdapter } from "@/judge/model";

// The contract is in evals/README.md. Never print the API key.
const need = (name: string) => {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set`);
  return v;
};
const count = (name: string) => {
  const n = Number(need(name));
  if (!Number.isInteger(n) || n < 1) throw new Error(`${name} must be a positive whole number`);
  return n;
};

const set = capEvalSet(loadEvalSet(need("EVAL_SET")), count("EVAL_MAX_PAPERS"));
const summary = await runEval(geminiAdapter(), set, count("EVAL_RUNS"));
writeFileSync(need("EVAL_OUTPUT"), JSON.stringify(summary));
console.log(`eval: score ${summary.score.toFixed(1)}, spread ${summary.spread.toFixed(1)}, top5 ${summary.top5.toFixed(2)}, ${summary.papers} papers, ${summary.runs.length} runs`);
