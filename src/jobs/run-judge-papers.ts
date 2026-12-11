import { modelAdapter } from "@/judge/model";
import { openStoreFromEnv } from "@/store";
import { judgeNewPapers } from "./judge-papers";

// Scores stored papers the judge has not seen yet, up to the per-run cap. RADAR_MODEL_PROVIDER picks the model; its key is read by the adapter, never logged.
const store = openStoreFromEnv();
try {
  await judgeNewPapers({ model: modelAdapter(), store, log: console.log });
} finally {
  await store.close();
}
