import { existsSync, readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { JUDGE_CONFIG } from "@/config/industries";
import { modelAdapter, modelProvider } from "@/judge/model";
import { openStoreFromEnv } from "@/store";
import type { Item } from "@/store/types";
import { capEvalSet, loadEvalSet } from "../eval-set";
import { sampleReport, trialReport } from "./report";
import { sampleItems } from "./sample";
import { savedReplies } from "./saved-replies";
import { runSampleTrial, runTrial, type TrialResult } from "./trial";

// The trial of issue #137. After the decision, delete this folder and the package.json script,
// and stop exporting `pearson` from src/evals/metrics.ts.
//   npm run trial:finer-scores                   the 20 eval papers, judged with both prompts (40 calls)
//   npm run trial:finer-scores -- --sample 60    60 papers from the store (DATABASE_URL), trial prompt only (60 calls)
const REPLIES = ".cache/finer-scores/replies.json"; // git-ignored

// Never print the API key. On a laptop it can sit in .env.local.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const { values } = parseArgs({ options: { sample: { type: "string" } } });
const sampleSize = values.sample === undefined ? undefined : Number(values.sample);
if (sampleSize !== undefined && (!Number.isInteger(sampleSize) || sampleSize < 2)) throw new Error("--sample must be a whole number, at least 2");

// the eval gate's own cap, so these are the papers the gate scores
const { maxPapers } = JSON.parse(readFileSync("evals/config.json", "utf8")) as { maxPapers: number };
const set = capEvalSet(loadEvalSet("evals"), maxPapers);
if (set.length < 2) throw new Error("the trial needs at least 2 rated papers");

/** Judged items from the store, read only: no migration, and a missing SQLite file is an error rather than a new database. */
async function storedItems(): Promise<Item[]> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("--sample reads the store: set DATABASE_URL, for example DATABASE_URL=sqlite:data/radar.db");
  if (url.startsWith("sqlite:") && !existsSync(url.slice("sqlite:".length))) throw new Error(`no database at ${url}`);
  const store = openStoreFromEnv(url);
  try {
    return await store.listItems();
  } finally {
    await store.close();
  }
}

const provider = modelProvider();
const name = provider === "claude" ? process.env.CLAUDE_MODEL || JUDGE_CONFIG.claude.model : process.env.GEMINI_MODEL || JUDGE_CONFIG.model;
const deps = { model: modelAdapter(), replies: savedReplies(REPLIES, name), log: console.log };

/** Why a run stopped before every reply was in, and what to do next. */
function stopped(result: Extract<TrialResult, { done: false }>): void {
  if (result.reason === "quota") {
    console.log(`The model's quota is used up, so the trial stopped. ${result.missing} calls are left; run the same command again after the quota resets.`);
  } else {
    console.error(`${result.missing} calls failed (see "skipped" above). Run the same command again to retry only those.`);
    process.exitCode = 1;
  }
}

if (sampleSize === undefined) {
  const result = await runTrial({ ...deps, set });
  if (result.done) console.log(`\n${trialReport(result.papers, result.calls, { provider, name })}`);
  else stopped(result);
} else {
  const items = sampleItems(await storedItems(), new Set(set.map((p) => p.id)), sampleSize);
  if (items.length < 2) throw new Error(`the store has ${items.length} judged papers outside the eval papers; the sample needs at least 2`);
  if (items.length < sampleSize) console.log(`The store has only ${items.length} judged papers outside the eval papers, so the sample has ${items.length}.`);
  const result = await runSampleTrial({ ...deps, items });
  if (result.done) console.log(`\n${sampleReport(result.papers, result.calls, { provider, name })}`);
  else stopped(result);
}
