import { JUDGE_CONFIG, categoriesFor } from "@/config/industries";
import { JUDGE_SCALE, judgePaper, type Judged } from "@/judge/judge";
import { isQuotaError, ModelSetupError, type ModelAdapter } from "@/judge/model";
import type { Paper } from "@/sources/arxiv/types";
import type { Store } from "@/store";

/** `waiting` counts every paper still unjudged after the run: beyond the cap, left by the quota, or skipped. */
export type JudgeSummary = { judged: number; skipped: number; waiting: number; quotaReached: boolean };

/** Re-exported for the jobs that already import it from here. */
export { isQuotaError };

/** This many failures in a row means something is wrong for every paper (a bad key, an outage), not one odd reply. */
export const FAILURES_IN_A_ROW = 3;

/** How one pass over a list of papers went. */
type PassResult = { judged: number; skipped: number; quotaReached: boolean };

/**
 * Judge `papers` one at a time, handing each validated result to `save` as it goes. Running out of model quota
 * (Gemini's free tier, or a Claude rate limit) is a normal end: the pass stops cleanly and the rest wait for the
 * next run. A paper that fails on its own (say, a reply that fails validation) is skipped and tried again next run,
 * so it can't hold up the papers behind it. Failures in a row, or a setup problem, fail the pass. `what` names the
 * pass in the log lines.
 */
async function judgeEach(
  model: ModelAdapter,
  papers: readonly Paper[],
  save: (paper: Paper, judged: Judged) => Promise<void>,
  log: (line: string) => void,
  what: string,
): Promise<PassResult> {
  let judged = 0;
  let skipped = 0;
  let inARow = 0;
  let quotaReached = false;
  try {
    for (const p of papers) {
      try {
        await save(p, await judgePaper(model, p));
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
    log(`${what} ${judged} of ${papers.length} papers${skipped ? `, skipped ${skipped}` : ""}`);
  }
  return { judged, skipped, quotaReached };
}

/**
 * Judge stored papers the judge has not seen yet, saving each as it goes (see judgeEach for quota and failures).
 * Only papers in today's industries: ones imported for a dropped industry would only use up quota.
 */
export async function judgeNewPapers(deps: {
  model: ModelAdapter;
  store: Store;
  limit?: number;
  log?: (line: string) => void;
}): Promise<JudgeSummary> {
  const log = deps.log ?? (() => {});
  await deps.store.migrate();
  const papers = await deps.store.listPapersToJudge(deps.limit ?? JUDGE_CONFIG.maxPapersPerRun, categoriesFor());
  const pass = await judgeEach(deps.model, papers, (p, j) => deps.store.saveScores(p.id, j), log, "judged");
  return { ...pass, waiting: await deps.store.countPapersToJudge(categoriesFor()) };
}

/** `waiting` counts papers still on the old scale after the run, in today's industries. */
export type RejudgeSummary = { rejudged: number; skipped: number; waiting: number; quotaReached: boolean };

/**
 * Judge stored papers again on the judge's scale (ADR 0013): papers still scored on an older one, newest first, at
 * most `limit` (config by default) and only in today's industries. One model call per paper. Each new result
 * replaces the old scores in one write, keeping when the paper was first judged; when a call fails, the paper keeps
 * its old scores and waits for the next run. Thumbs, saves, notes and marks live in other tables and are not touched.
 * Quota and failures end the pass as they do for new papers (see judgeEach).
 */
export async function rejudgePapers(deps: {
  model: ModelAdapter;
  store: Store;
  limit?: number;
  log?: (line: string) => void;
}): Promise<RejudgeSummary> {
  const log = deps.log ?? (() => {});
  await deps.store.migrate();
  const limit = Math.max(0, deps.limit ?? JUDGE_CONFIG.maxRejudgePerRun);
  const papers = limit > 0 ? await deps.store.listPapersToRejudge(JUDGE_SCALE, limit, categoriesFor()) : [];
  const save = async (p: Paper, j: Judged) => {
    if (!(await deps.store.saveRejudged(p.id, j))) throw new Error("its scores were removed while it was judged again");
  };
  const pass = await judgeEach(deps.model, papers, save, log, "judged again");
  return { rejudged: pass.judged, skipped: pass.skipped, quotaReached: pass.quotaReached, waiting: await deps.store.countPapersToRejudge(JUDGE_SCALE, categoriesFor()) };
}
