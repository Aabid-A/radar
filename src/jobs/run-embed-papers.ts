import { EMBED_CONFIG } from "@/config/industries";
import { embeddingAdapter, MISSING_CREDENTIAL } from "@/judge/model";
import { loadLocalEnv } from "@/local/env";
import { takeUpdateLock } from "@/local/update-lock";
import { openStoreFromEnv } from "@/store";
import { embedNewPapers } from "./embed-papers";

// `npm run embed:papers`: give judged papers without a meaning vector one, up to EMBED_CONFIG.maxPapersPerRun.
// Reads .env.local like `npm run update` and takes the same lock, so the two never write at once.
// Always Gemini, whatever RADAR_MODEL_PROVIDER says. The key is read by the adapter, never logged.
loadLocalEnv();
const embedder = embeddingAdapter();
if (!embedder) {
  console.error(`${MISSING_CREDENTIAL.gemini}\nMeaning vectors come from Gemini only.`);
  process.exitCode = 1;
} else {
  const lock = takeUpdateLock();
  if (!lock.taken) {
    console.log("An update is running; it makes meaning vectors too. Try again when it has finished.");
  } else {
    const store = openStoreFromEnv();
    try {
      console.log(`Making meaning vectors with ${embedder.model}, ${EMBED_CONFIG.batchSize} papers a call.`);
      const r = await embedNewPapers({ embedder, store, log: console.log });
      console.log(r.waiting ? `${r.waiting} papers still wait; run this again later.` : "Every judged paper has a meaning vector.");
    } finally {
      await store.close();
      lock.release();
    }
  }
}
