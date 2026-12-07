import { IMPORT_CONFIG } from "@/config/industries";
import { parseAtomFeed } from "./parse";
import type { Paper } from "./types";

const API = "https://export.arxiv.org/api/query";
// No personal details in the User-Agent (see CODING_STANDARDS.md).
const USER_AGENT = "radar-paper-import/0.1";

export type ResponseCache = {
  get(key: string): Promise<{ body: string; storedAt: number } | undefined>;
  set(key: string, body: string, storedAt: number): Promise<void>;
};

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
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  const interval = deps.minRequestIntervalMs ?? IMPORT_CONFIG.minRequestIntervalMs;
  const maxRetries = deps.maxRetries ?? IMPORT_CONFIG.maxRetries;
  const backoffBase = deps.backoffBaseMs ?? IMPORT_CONFIG.backoffBaseMs;
  const ttl = deps.cacheTtlMs ?? IMPORT_CONFIG.cacheTtlMs;
  let lastRequestAt = -Infinity;

  async function rateLimit() {
    const wait = lastRequestAt + interval - now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = now();
  }

  async function getText(url: string): Promise<string> {
    const cached = await deps.cache?.get(url);
    if (cached && now() - cached.storedAt < ttl) return cached.body;

    for (let attempt = 0; ; attempt++) {
      await rateLimit();
      const res = await doFetch(url, { headers: { "User-Agent": USER_AGENT } });
      if (res.ok) {
        const body = await res.text();
        await deps.cache?.set(url, body, now());
        return body;
      }
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= maxRetries) {
        throw new ArxivError(`arXiv request failed with status ${res.status}`);
      }
      const retryAfter = Number(res.headers.get("retry-after"));
      await sleep(retryAfter > 0 ? retryAfter * 1000 : backoffBase * 2 ** attempt);
    }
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
