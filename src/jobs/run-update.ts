import { geminiAdapter } from "@/judge/model";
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

// `npm run update`: fetch, judge and enrich new papers for a laptop Radar. GEMINI_API_KEY is read, never logged.
const db = loadLocalEnv();
if (!process.env.GEMINI_API_KEY) {
  console.error(
    "GEMINI_API_KEY is missing. Get a free key at https://aistudio.google.com/apikey, then add a line\n" +
      "  GEMINI_API_KEY=<your key>\nto .env.local in this folder (it is git-ignored) and run `npm run update` again.",
  );
  process.exit(1);
}
console.log(`Updating ${db}. Judging runs at Gemini's free-tier pace (about 8 papers a minute), so a big batch takes a while.`);
const store = openStoreFromEnv();
try {
  await store.migrate();
  const { ok, lines } = await runUpdate(
    {
      importPapers: () => importArxiv({ client: createArxivClient({ cache: createFileCache(".cache/arxiv") }), store, log: console.log }),
      judge: () => judgeNewPapers({ model: geminiAdapter(), store, log: console.log }),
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
