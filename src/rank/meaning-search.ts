/**
 * The one model call a search makes (ADR 0011): the query's meaning vector. When it can't be had, the search
 * goes by words and says why, in one line. A vector is kept a while, so "Show more" and a filter change don't
 * ask for the same one again.
 */
import { EMBED_CONFIG, SEARCH_CONFIG } from "@/config/industries";
import { isQuotaError, type EmbeddingAdapter } from "@/judge/model";
import type { Store } from "@/store/types";
import type { Meaning } from "./search";

/**
 * Why a search went by words: Gemini asked to slow down (HTTP 429), the call took too long or failed, there is no
 * key, or no paper searched has a vector. A 429 inside the search's few seconds may be a per-minute limit, so it is
 * never reported as the day's quota.
 */
export type WordsBecause = "limit" | "slow" | "failed" | "no-key" | "no-vectors";

export type SearchBy = { by: "meaning"; meaning: Meaning } | { by: "words"; because: WordsBecause };

/** Searches' vectors, by model label and exact text; only successes are kept. */
export type QueryCache = {
  get(model: string, q: string): number[] | undefined;
  set(model: string, q: string, vector: number[]): void;
};

/** How many searches' vectors are kept (about 3 KB each), and for how long. */
export const QUERY_CACHE = { maxEntries: 100, ttlMs: 30 * 60 * 1000 } as const;

/** A small in-memory cache: past `maxEntries` the oldest search goes, and each is forgotten after `ttlMs`. */
export function queryCache({
  maxEntries = QUERY_CACHE.maxEntries,
  ttlMs = QUERY_CACHE.ttlMs,
  now = Date.now,
}: { maxEntries?: number; ttlMs?: number; now?: () => number } = {}): QueryCache {
  const kept = new Map<string, { vector: number[]; until: number }>();
  const key = (model: string, q: string) => `${model}\n${q}`;
  return {
    get(model, q) {
      const k = key(model, q);
      const hit = kept.get(k);
      if (!hit) return undefined;
      if (now() >= hit.until) {
        kept.delete(k);
        return undefined;
      }
      return hit.vector;
    },
    set(model, q, vector) {
      const k = key(model, q);
      kept.delete(k);
      kept.set(k, { vector, until: now() + ttlMs });
      while (kept.size > maxEntries) kept.delete(kept.keys().next().value!);
    },
  };
}

/** The server's one cache, shared by every search. */
const shared = queryCache();

/**
 * How to search `paperIds` for `q`: by meaning when the embedder answers in time, else by words. Makes at most
 * one embedding call, none when no paper in `paperIds` has a vector to compare with, and none when the same
 * search (trimmed) was embedded a short while ago.
 */
export async function searchBy(
  typed: string,
  embedder: EmbeddingAdapter | undefined,
  store: Pick<Store, "listVectors">,
  paperIds: readonly string[],
  { log = console.warn, cache = shared, now = Date.now }: { log?: (line: string) => void; cache?: QueryCache; now?: () => number } = {},
): Promise<SearchBy> {
  // one search however it is spaced: the cache key and the text embedded are the same
  const q = typed.trim();
  if (!embedder) return { by: "words", because: "no-key" };
  const vectors = await store.listVectors(embedder.model);
  if (!paperIds.some((id) => vectors.has(id))) return { by: "words", because: "no-vectors" };
  const meaning = (query: number[]): SearchBy => ({ by: "meaning", meaning: { query, vectors, gap: SEARCH_CONFIG.gap, floor: SEARCH_CONFIG.floor } });
  const kept = cache.get(embedder.model, q);
  if (kept) return meaning(kept);
  const started = now();
  try {
    const query = await embedder.embedQuery(q);
    cache.set(embedder.model, q, query);
    return meaning(query);
  } catch (e) {
    // the adapter's messages carry the HTTP status and never the key
    log(`Search by meaning fell back to words: ${e instanceof Error ? e.message : "embedding failed"}`);
    if (isQuotaError(e)) return { by: "words", because: "limit" };
    return { by: "words", because: now() - started >= EMBED_CONFIG.queryTimeoutMs ? "slow" : "failed" };
  }
}
