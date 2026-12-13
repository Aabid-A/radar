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
 * fails on its own is tried again next run; failures in a row fail the step.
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
  try {
    for (let start = 0; start < papers.length; start += size) {
      const batch = papers.slice(start, start + size);
      try {
        const vectors = await embedder.embedDocuments(batch.map((p) => ({ title: p.title, text: p.abstract })));
        for (const [k, p] of batch.entries()) await store.saveVector(p.id, embedder.model, vectors[k]!);
        embedded += batch.length;
        inARow = 0;
      } catch (e) {
        if (isQuotaError(e) || e instanceof ModelSetupError || ++inARow >= FAILURES_IN_A_ROW) throw e;
        failed += batch.length;
        log(`skipped ${batch.length} papers from ${batch[0]!.id}: ${e instanceof Error ? e.message : "embedding failed"}`);
      }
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
