import { EMBED_CONFIG } from "@/config/industries";
import { ModelSetupError, type EmbeddingAdapter } from "@/judge/model";
import type { Store } from "@/store";
import { FAILURES_IN_A_ROW, isQuotaError } from "./judge-papers";

/**
 * `waiting` counts judged papers still without a vector from today's model after the run. `skipped`
 * says why no vectors were made at all (no Gemini key), when that is so.
 */
export type EmbedSummary = { embedded: number; failed: number; waiting: number; quotaReached: boolean; skipped?: string };

/** What the update says when there is no Gemini key to make vectors with (the Claude provider without one). */
export const NO_EMBEDDING_KEY = "no GEMINI_API_KEY, and meaning vectors come from Gemini only";

/**
 * Give judged papers a meaning vector from the embedding model, a batch per call, saving each batch as
 * it goes. Papers with a vector from another model count as having none, so a changed model re-embeds
 * them. As with judging, a spent quota is a normal end: the rest wait for the next run. A batch that
 * fails on its own is tried again one paper at a time, so one paper Gemini won't take leaves out only
 * itself; that one is tried again next run. Failures in a row fail the step.
 */
export async function embedNewPapers(deps: {
  embedder: EmbeddingAdapter | undefined;
  store: Store;
  limit?: number;
  batchSize?: number;
  log?: (line: string) => void;
}): Promise<EmbedSummary> {
  const log = deps.log ?? (() => {});
  const { embedder, store } = deps;
  if (!embedder) {
    log(`No meaning vectors made: ${NO_EMBEDDING_KEY}`);
    return { embedded: 0, failed: 0, waiting: 0, quotaReached: false, skipped: NO_EMBEDDING_KEY };
  }
  await store.migrate();
  const papers = await store.listPapersToEmbed(embedder.model, deps.limit ?? EMBED_CONFIG.maxPapersPerRun);
  const size = deps.batchSize ?? EMBED_CONFIG.batchSize;
  let embedded = 0;
  let failed = 0;
  let inARow = 0;
  let quotaReached = false;
  /**
   * Embeds and saves `group` in one call; false when it fails on its own. The quota or a setup problem ends the
   * run. Papers that fail one at a time count toward the failures in a row; a batch is retried paper by paper first.
   */
  const embedGroup = async (group: typeof papers): Promise<boolean> => {
    try {
      const vectors = await embedder.embedDocuments(group.map((p) => ({ title: p.title, text: p.abstract })));
      for (const [k, p] of group.entries()) await store.saveVector(p.id, embedder.model, vectors[k]!);
      embedded += group.length;
      inARow = 0;
      return true;
    } catch (e) {
      if (isQuotaError(e) || e instanceof ModelSetupError) throw e;
      if (group.length > 1) return false;
      if (++inARow >= FAILURES_IN_A_ROW) throw e;
      failed++;
      log(`skipped paper ${group[0]!.id}: ${e instanceof Error ? e.message : "embedding failed"}`);
      return false;
    }
  };
  try {
    for (let start = 0; start < papers.length; start += size) {
      const batch = papers.slice(start, start + size);
      // one paper Gemini won't take fails its whole batch: then try them one at a time, so only that one waits
      if (!(await embedGroup(batch)) && batch.length > 1) for (const p of batch) await embedGroup([p]);
    }
  } catch (e) {
    if (!isQuotaError(e)) throw e;
    quotaReached = true;
    log(`Embedding quota reached after ${embedded} of ${papers.length} papers; the rest wait for the next run`);
  } finally {
    log(`gave ${embedded} of ${papers.length} papers a meaning vector (${embedder.model})${failed ? `, ${failed} failed` : ""}`);
  }
  return { embedded, failed, waiting: await store.countPapersToEmbed(embedder.model), quotaReached };
}
