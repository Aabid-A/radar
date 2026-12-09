import { JUDGE_CONFIG } from "@/config/industries";
import { judgePaper } from "@/judge/judge";
import { geminiAdapter } from "@/judge/model";
import { openStoreFromEnv } from "@/store";

// Scores stored papers the judge has not seen yet, up to the per-run cap. GEMINI_API_KEY is read by the adapter, never logged.
const store = openStoreFromEnv();
try {
  await store.migrate();
  const papers = await store.listPapersToJudge(JUDGE_CONFIG.maxPapersPerRun);
  const model = geminiAdapter();
  let done = 0;
  try {
    // Save each paper as it is judged, so a rate-limit failure keeps the earlier scores.
    for (const p of papers) {
      await store.saveScores(p.id, await judgePaper(model, p));
      done++;
    }
  } finally {
    console.log(`judged ${done} of ${papers.length} papers`);
  }
} finally {
  await store.close();
}
