import { createArxivClient } from "@/sources/arxiv/client";
import { createFileCache } from "@/sources/arxiv/file-cache";
import { openStoreFromEnv } from "@/store";
import { importArxiv } from "./import-arxiv";

const store = openStoreFromEnv();
try {
  await importArxiv({
    client: createArxivClient({ cache: createFileCache(".cache/arxiv") }),
    store,
    log: console.log,
  });
} finally {
  await store.close();
}
