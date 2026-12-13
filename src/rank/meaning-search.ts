/**
 * The one model call a search makes (ADR 0011): the query's meaning vector. When it can't be had, the search
 * goes by words and says why, in one line.
 */
import { SEARCH_CONFIG } from "@/config/industries";
import { isQuotaError, type EmbeddingAdapter } from "@/judge/model";
import type { Store } from "@/store/types";
import type { Meaning } from "./search";

/** Why a search went by words: the quota is spent, the call failed or took too long, no key, or no paper has a vector. */
export type WordsBecause = "quota" | "failed" | "no-key" | "no-vectors";

export type SearchBy = { by: "meaning"; meaning: Meaning } | { by: "words"; because: WordsBecause };

/**
 * How to search `paperIds` for `q`: by meaning when the embedder answers in time, else by words. Makes at most
 * one embedding call, and none when no paper in `paperIds` has a vector to compare with.
 */
export async function searchBy(
  q: string,
  embedder: EmbeddingAdapter | undefined,
  store: Pick<Store, "listVectors">,
  paperIds: readonly string[],
  log: (line: string) => void = console.warn,
): Promise<SearchBy> {
  if (!embedder) return { by: "words", because: "no-key" };
  const vectors = await store.listVectors(embedder.model);
  if (!paperIds.some((id) => vectors.has(id))) return { by: "words", because: "no-vectors" };
  try {
    const query = await embedder.embedQuery(q);
    return { by: "meaning", meaning: { query, vectors, gap: SEARCH_CONFIG.gap, floor: SEARCH_CONFIG.floor } };
  } catch (e) {
    // the adapter's messages carry the HTTP status and never the key
    log(`Search by meaning fell back to words: ${e instanceof Error ? e.message : "embedding failed"}`);
    return { by: "words", because: isQuotaError(e) ? "quota" : "failed" };
  }
}
