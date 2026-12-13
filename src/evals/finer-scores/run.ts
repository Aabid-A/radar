import { existsSync, readFileSync } from "node:fs";
import { JUDGE_CONFIG } from "@/config/industries";
import { modelAdapter, modelProvider } from "@/judge/model";
import { capEvalSet, loadEvalSet } from "../eval-set";
import { trialReport } from "./report";
import { savedReplies } from "./saved-replies";
import { runTrial } from "./trial";

// `npm run trial:finer-scores`, the trial of issue #137. After the decision, delete this folder and that script,
// and stop exporting `pearson` from src/evals/metrics.ts.
const REPLIES = ".cache/finer-scores/replies.json"; // git-ignored

// Never print the API key. On a laptop it can sit in .env.local.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

// the eval gate's own cap, so these are the papers the gate scores
const { maxPapers } = JSON.parse(readFileSync("evals/config.json", "utf8")) as { maxPapers: number };
const set = capEvalSet(loadEvalSet("evals"), maxPapers);
if (set.length < 2) throw new Error("the trial needs at least 2 rated papers");

const provider = modelProvider();
const name = provider === "claude" ? process.env.CLAUDE_MODEL || JUDGE_CONFIG.claude.model : process.env.GEMINI_MODEL || JUDGE_CONFIG.model;

const result = await runTrial({ model: modelAdapter(), set, replies: savedReplies(REPLIES, name), log: console.log });
if (result.done) {
  console.log(`\n${trialReport(result.papers, result.calls, { provider, name })}`);
} else if (result.reason === "quota") {
  console.log(`The model's quota is used up, so the trial stopped. ${result.missing} calls are left; run the same command again after the quota resets.`);
} else {
  console.error(`${result.missing} calls failed (see "skipped" above). Run the same command again to retry only those.`);
  process.exitCode = 1;
}
