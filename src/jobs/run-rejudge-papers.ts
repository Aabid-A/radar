import { modelAdapter } from "@/judge/model";
import { openStoreFromEnv } from "@/store";
import { rejudgePapers } from "./judge-papers";

// `npm run rejudge:papers`: judges stored papers again on the 1-10 scale (ADR 0013), newest first, up to the per-run
// cap. One model call per paper. RADAR_MODEL_PROVIDER picks the model; its key is read by the adapter, never logged.
const store = openStoreFromEnv();
try {
  const r = await rejudgePapers({ model: modelAdapter(), store, log: console.log });
  console.log(`${r.waiting} papers still on the 1-5 scale${r.quotaReached ? "; the model's quota is used up for now" : ""}.`);
} finally {
  await store.close();
}
