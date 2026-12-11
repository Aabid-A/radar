import { existsSync, writeFileSync } from "node:fs";
import { capEvalSet, loadEvalSet } from "@/evals/eval-set";
import { runEval } from "@/evals/run-eval";
import { modelAdapter, modelProvider } from "@/judge/model";

// The contract is in evals/README.md. Never print the API key.
// On a laptop, keys and RADAR_MODEL_PROVIDER can sit in .env.local; in CI the environment has them.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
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
const model = modelAdapter();
const summary = await runEval(model, set, count("EVAL_RUNS"));
writeFileSync(need("EVAL_OUTPUT"), JSON.stringify({ ...summary, provider: modelProvider() }));
const spent = model.usage?.();
if (spent && spent.calls > 0) {
  const per = (n: number) => Math.round(n / spent.calls);
  console.log(`tokens per paper: ${per(spent.inputTokens)} in, ${per(spent.outputTokens)} out (${spent.calls} calls)`);
}
console.log(`eval (${modelProvider()}): score ${summary.score.toFixed(1)}, spread ${summary.spread.toFixed(1)}, top5 ${summary.top5.toFixed(2)}, ${summary.papers} papers, ${summary.runs.length} runs`);
