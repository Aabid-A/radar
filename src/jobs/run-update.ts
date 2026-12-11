import { MISSING_CREDENTIAL, modelAdapter, modelProvider, type ModelProvider } from "@/judge/model";
import { loadLocalEnv } from "@/local/env";
import { createArxivClient } from "@/sources/arxiv/client";
import { createFileCache } from "@/sources/file-cache";
import { createGithubClient } from "@/sources/github/client";
import { createOpenAlexClient } from "@/sources/openalex/client";
import { openStoreFromEnv } from "@/store";
import { enrichPapers } from "./enrich-papers";
import { importArxiv } from "./import-arxiv";
import { judgeNewPapers } from "./judge-papers";
import { runUpdate } from "./update";

// `npm run update`: fetch, judge and enrich new papers for a laptop Radar. API keys are read, never logged.
const db = loadLocalEnv();
let provider: ModelProvider;
try {
  provider = modelProvider();
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
// Claude's credential may be an `ant auth login` profile, which only the SDK can find: a missing one shows up on the first call.
if (provider === "gemini" && !process.env.GEMINI_API_KEY) {
  console.error(`${MISSING_CREDENTIAL.gemini}\nThen run \`npm run update\` again.`);
  process.exit(1);
}
console.log(
  provider === "gemini"
    ? `Updating ${db}. Judging runs at Gemini's free-tier pace (about 8 papers a minute), so a big batch takes a while.`
    : `Updating ${db}, judging with Claude.`,
);
const store = openStoreFromEnv();
try {
  await store.migrate();
  const { ok, lines } = await runUpdate(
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
  console.log(["", "Done.", ...lines].join("\n"));
  process.exitCode = ok ? 0 : 1;
} finally {
  await store.close();
}
