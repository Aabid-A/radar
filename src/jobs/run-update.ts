import { MISSING_CREDENTIAL, modelAdapter, ModelSetupError, modelProvider, type ModelProvider } from "@/judge/model";
import { loadLocalEnv } from "@/local/env";
import { takeUpdateLock } from "@/local/update-lock";
import { startUpdateRun } from "@/local/update-runs";
import { createArxivClient } from "@/sources/arxiv/client";
import { createFileCache } from "@/sources/file-cache";
import { createGithubClient } from "@/sources/github/client";
import { createOpenAlexClient } from "@/sources/openalex/client";
import { openStoreFromEnv } from "@/store";
import { enrichPapers } from "./enrich-papers";
import { importArxiv } from "./import-arxiv";
import { judgeNewPapers } from "./judge-papers";
import { failedResult, runUpdate, updateOutcome, type UpdateResult } from "./update";

// `npm run update`: fetch, judge and enrich new papers for a laptop Radar. API keys are read, never logged.
// Each update run takes the update lock, saves its output to data/logs/ and writes a run record.
const db = loadLocalEnv();

async function update(): Promise<UpdateResult> {
  let provider: ModelProvider;
  try {
    provider = modelProvider();
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return failedResult("Setup", e);
  }
  // Claude's credential may be an `ant auth login` profile, which only the SDK can find: a missing one shows up on the first call.
  if (provider === "gemini" && !process.env.GEMINI_API_KEY) {
    console.error(`${MISSING_CREDENTIAL.gemini}\nThen run \`npm run update\` again.`);
    return failedResult("Setup", new ModelSetupError(MISSING_CREDENTIAL.gemini));
  }
  console.log(
    provider === "gemini"
      ? `Updating ${db}. Judging runs at Gemini's free-tier pace (about 8 papers a minute), so a big batch takes a while.`
      : `Updating ${db}, judging with Claude.`,
  );
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    const result = await runUpdate(
      {
        importPapers: () => importArxiv({ client: createArxivClient({ cache: createFileCache(".cache/arxiv") }), store, log: console.log }),
        judge: () => judgeNewPapers({ model: modelAdapter(), store, log: console.log }),
        enrich: () =>
          enrichPapers({
            openAlex: createOpenAlexClient({ cache: createFileCache(".cache/openalex") }),
            github: createGithubClient({ cache: createFileCache(".cache/github"), token: process.env.GITHUB_TOKEN }),
            store,
            log: console.log,
          }),
      },
      console.log,
    );
    console.log(["", "Done.", ...result.lines].join("\n"));
    return result;
  } finally {
    await store.close();
  }
}

const lock = takeUpdateLock();
if (!lock.taken) {
  const { pid, startedAt } = lock.holder;
  console.log(`An update is already running (started ${new Date(startedAt).toLocaleString()}${pid ? `, process ${pid}` : ""}).`);
} else {
  let result: UpdateResult = failedResult("Update", new Error("the update did not finish"));
  try {
    const run = startUpdateRun();
    try {
      result = await update();
    } catch (e) {
      result = failedResult("Update", e);
      console.error(result.lines[0]);
    } finally {
      const { lines, waiting, failed } = result;
      const record = run.finish({ outcome: updateOutcome(result), lines, waiting, ...(failed && { failed }) });
      console.log(`Run recorded (${record.outcome}); log in data/logs/${record.log}.`);
    }
  } finally {
    lock.release();
  }
  process.exitCode = result.ok ? 0 : 1;
}
