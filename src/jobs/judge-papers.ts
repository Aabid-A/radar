import { JUDGE_CONFIG } from "@/config/industries";
import { judgePaper } from "@/judge/judge";
import type { ModelAdapter } from "@/judge/model";
import type { Store } from "@/store";

export type JudgeSummary = { judged: number; waiting: number; quotaReached: boolean };

/** The adapter gives up on a 429 only after its retries, so this means the daily quota is spent. */
export const isQuotaError = (e: unknown): boolean => e instanceof Error && e.message.includes("(HTTP 429)");

/**
 * Judge stored papers the judge has not seen yet, saving each as it goes. Running out of
 * Gemini quota is a normal end on the free tier: the run stops cleanly and the rest wait
 * for tomorrow. Any other error still fails the run.
 */
export async function judgeNewPapers(deps: {
  model: ModelAdapter;
  store: Store;
  limit?: number;
  log?: (line: string) => void;
}): Promise<JudgeSummary> {
  const log = deps.log ?? (() => {});
  await deps.store.migrate();
  const papers = await deps.store.listPapersToJudge(deps.limit ?? JUDGE_CONFIG.maxPapersPerRun);
  let judged = 0;
  try {
    for (const p of papers) {
      await deps.store.saveScores(p.id, await judgePaper(deps.model, p));
      judged++;
    }
  } catch (e) {
    if (!isQuotaError(e)) throw e;
    log(`Gemini quota reached after ${judged} of ${papers.length} papers; the rest wait for the next run`);
    return { judged, waiting: papers.length - judged, quotaReached: true };
  } finally {
    log(`judged ${judged} of ${papers.length} papers`);
  }
  return { judged, waiting: 0, quotaReached: false };
}
