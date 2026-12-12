// Shared by every source adapter: cache, minimum interval between requests, back-off on 429 and 5xx.
// No personal details in the User-Agent (see CODING_STANDARDS.md).
export type ResponseCache = {
  get(key: string): Promise<{ body: string; storedAt: number } | undefined>;
  set(key: string, body: string, storedAt: number): Promise<void>;
};

export type PoliteFetchDeps = {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  cache?: ResponseCache;
  minRequestIntervalMs: number;
  maxRetries: number;
  backoffBaseMs: number;
  cacheTtlMs: number;
  /** Most time one `getText` call may take, its waits, retries and reading the body included. Unset: no limit. */
  maxTotalMs?: number;
  userAgent: string;
  /** Extra request headers, for example an API token read from the environment. Never logged. */
  headers?: Record<string, string>;
  /** Builds the error thrown when a request ends in failure. */
  makeError: (message: string) => Error;
};

/** Returns the body text, or `undefined` when the server answers 404. */
export function createPoliteFetcher(deps: PoliteFetchDeps) {
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  let lastRequestAt = -Infinity;

  async function rateLimit() {
    const wait = lastRequestAt + deps.minRequestIntervalMs - now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = now();
  }

  async function request(url: string, deadline = Infinity, signal?: AbortSignal): Promise<string | undefined> {
    for (let attempt = 0; ; attempt++) {
      await rateLimit();
      const res = await doFetch(url, { headers: { "User-Agent": deps.userAgent, ...deps.headers }, signal });
      if (res.ok) {
        const body = await res.text();
        await deps.cache?.set(url, body, now());
        return body;
      }
      if (res.status === 404) return undefined;
      const rateLimited = res.status === 429 || (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0");
      const retryable = rateLimited || res.status >= 500;
      const retryAfter = Number(res.headers.get("retry-after"));
      const wait = retryAfter > 0 ? retryAfter * 1000 : deps.backoffBaseMs * 2 ** attempt;
      if (!retryable || attempt >= deps.maxRetries || now() + wait >= deadline) {
        throw deps.makeError(`request failed with status ${res.status}`);
      }
      await sleep(wait);
    }
  }

  return async function getText(url: string): Promise<string | undefined> {
    const cached = await deps.cache?.get(url);
    if (cached && now() - cached.storedAt < deps.cacheTtlMs) return cached.body;
    if (deps.maxTotalMs === undefined) return request(url);

    // The signal also makes retries real on a page: without one, Next.js answers a repeated fetch with the first reply.
    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(), deps.maxTotalMs);
    try {
      return await request(url, now() + deps.maxTotalMs, limit.signal);
    } catch (e) {
      if (limit.signal.aborted) throw deps.makeError(`request got no full answer within ${deps.maxTotalMs} ms`);
      throw e;
    } finally {
      clearTimeout(timer);
    }
  };
}
