import { createFileCache } from "@/sources/file-cache";
import { createGithubClient } from "@/sources/github/client";
import { createOpenAlexClient } from "@/sources/openalex/client";
import { openStoreFromEnv } from "@/store";
import { enrichPapers } from "./enrich-papers";

const store = openStoreFromEnv();
try {
  await enrichPapers({
    openAlex: createOpenAlexClient({ cache: createFileCache(".cache/openalex") }),
    github: createGithubClient({ cache: createFileCache(".cache/github"), token: process.env.GITHUB_TOKEN }),
    store,
    log: console.log,
  });
} finally {
  await store.close();
}
