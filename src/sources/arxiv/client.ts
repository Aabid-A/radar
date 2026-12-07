import { IMPORT_CONFIG } from "@/config/industries";
import { parseAtomFeed } from "./parse";
import { createPoliteFetcher, type ResponseCache } from "../polite-fetch";
import type { Paper } from "./types";

export type { ResponseCache };

const API = "https://export.arxiv.org/api/query";
const USER_AGENT = "radar-paper-import/0.1";

export type ArxivDeps = {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  cache?: ResponseCache;
  minRequestIntervalMs?: number;
  maxRetries?: number;
  backoffBaseMs?: number;
  cacheTtlMs?: number;
};

export class ArxivError extends Error {}

export function createArxivClient(deps: ArxivDeps = {}) {
  const fetchText = createPoliteFetcher({
    fetch: deps.fetch,
    sleep: deps.sleep,
    now: deps.now,
    cache: deps.cache,
    minRequestIntervalMs: deps.minRequestIntervalMs ?? IMPORT_CONFIG.minRequestIntervalMs,
    maxRetries: deps.maxRetries ?? IMPORT_CONFIG.maxRetries,
    backoffBaseMs: deps.backoffBaseMs ?? IMPORT_CONFIG.backoffBaseMs,
    cacheTtlMs: deps.cacheTtlMs ?? IMPORT_CONFIG.cacheTtlMs,
    userAgent: USER_AGENT,
    makeError: (m) => new ArxivError(`arXiv ${m}`),
  });

  async function getText(url: string): Promise<string> {
    const body = await fetchText(url);
    if (body === undefined) throw new ArxivError("arXiv request failed with status 404");
    return body;
  }

  return {
    /** Newest papers in one arXiv category. */
    async fetchCategory(category: string, maxResults: number): Promise<Paper[]> {
      const params = new URLSearchParams({
        search_query: `cat:${category}`,
        sortBy: "submittedDate",
        sortOrder: "descending",
        start: "0",
        max_results: String(maxResults),
      });
      return parseAtomFeed(await getText(`${API}?${params}`));
    },
  };
}

export type ArxivClient = ReturnType<typeof createArxivClient>;
