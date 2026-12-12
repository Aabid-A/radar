import { JUDGE_CONFIG, categoriesFor } from "@/config/industries";
import { judgePaper } from "@/judge/judge";
import { ModelSetupError, type ModelAdapter } from "@/judge/model";
import type { Store } from "@/store";

/** `waiting` counts every paper still unjudged after the run: beyond the cap, left by the quota, or skipped. */
export type JudgeSummary = { judged: number; skipped: number; waiting: number; quotaReached: boolean };

/** The adapter gives up on a 429 only after its retries, so this means the daily quota is spent. */
export const isQuotaError = (e: unknown): boolean => e instanceof Error && e.message.includes("(HTTP 429)");

/** This many failures in a row means something is wrong for every paper (a bad key, an outage), not one odd reply. */
export const FAILURES_IN_A_ROW = 3;

/**
 * Judge stored papers the judge has not seen yet, saving each as it goes. Running out of
 * model quota (Gemini's free tier, or a Claude rate limit) is a normal end: the run stops
 * cleanly and the rest wait for the next run. A paper that fails on its own (say, a reply that fails validation) is
 * skipped and tried again next run, so it can't hold up the papers behind it. Failures
 * in a row fail the run.
 */
export async function judgeNewPapers(deps: {
  model: ModelAdapter;
  store: Store;
  limit?: number;
  log?: (line: string) => void;
}): Promise<JudgeSummary> {
  const log = deps.log ?? (() => {});
  await deps.store.migrate();
  // Only papers in today's industries: ones imported for a dropped industry would only use up quota.
  const papers = await deps.store.listPapersToJudge(deps.limit ?? JUDGE_CONFIG.maxPapersPerRun, categoriesFor());
  let judged = 0;
  let skipped = 0;
  let inARow = 0;
  let quotaReached = false;
  try {
    for (const p of papers) {
      try {
        await deps.store.saveScores(p.id, await judgePaper(deps.model, p));
        judged++;
        inARow = 0;
      } catch (e) {
        if (isQuotaError(e) || e instanceof ModelSetupError || ++inARow >= FAILURES_IN_A_ROW) throw e;
        skipped++;
        log(`skipped paper ${p.id}: ${e instanceof Error ? e.message : "judge failed"}`);
      }
    }
  } catch (e) {
    if (!isQuotaError(e)) throw e;
    quotaReached = true;
    log(`Model quota reached after ${judged} of ${papers.length} papers; the rest wait for the next run`);
  } finally {
    log(`judged ${judged} of ${papers.length} papers${skipped ? `, skipped ${skipped}` : ""}`);
  }
  return { judged, skipped, waiting: await deps.store.countPapersToJudge(categoriesFor()), quotaReached };
}
