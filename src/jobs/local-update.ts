import { categoriesFor } from "@/config/industries";
import { embeddingAdapter, MISSING_CREDENTIAL, modelAdapter, ModelSetupError, modelProvider, type ModelProvider } from "@/judge/model";
import { databaseLabel } from "@/local/env";
import { createArxivClient } from "@/sources/arxiv/client";
import { createFileCache } from "@/sources/file-cache";
import { createGithubClient } from "@/sources/github/client";
import { createOpenAlexClient } from "@/sources/openalex/client";
import { openStoreFromEnv } from "@/store";
import { embedNewPapers } from "./embed-papers";
import { paperPdfs } from "@/pdf/paper-pdfs";
import { enrichPapers } from "./enrich-papers";
import { explainPapers } from "./explain-papers";
import { importArxiv } from "./import-arxiv";
import { judgeNewPapers, rejudgePapers } from "./judge-papers";
import { failedResult, runUpdate, type UpdateResult } from "./update";

/** The update steps both `npm run update` and the autopilot run: check the key, open the store, import, judge, judge again, embed, enrich, explain. Keys are read, never logged. */
export async function runLocalUpdate(databaseUrl: string): Promise<UpdateResult> {
  const db = databaseLabel(databaseUrl);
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
        rejudge: () => rejudgePapers({ model: modelAdapter(), store, log: console.log }),
        // Gemini makes the vectors even when Claude judges; with no Gemini key the step says so and skips.
        embed: () => embedNewPapers({ embedder: embeddingAdapter(), store, log: console.log }),
        enrich: () =>
          enrichPapers({
            openAlex: createOpenAlexClient({ cache: createFileCache(".cache/openalex") }),
            github: createGithubClient({ cache: createFileCache(".cache/github"), token: process.env.GITHUB_TOKEN }),
            store,
            log: console.log,
          }),
        explain: () => explainPapers({ model: modelAdapter(), store, pdfs: paperPdfs, log: console.log }),
        countWaiting: () => store.countPapersToJudge(categoriesFor()),
      },
      console.log,
    );
    console.log(["", "Done.", ...result.lines].join("\n"));
    return result;
  } finally {
    await store.close();
  }
}
