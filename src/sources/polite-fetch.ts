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

  return async function getText(url: string): Promise<string | undefined> {
    const cached = await deps.cache?.get(url);
    if (cached && now() - cached.storedAt < deps.cacheTtlMs) return cached.body;

    for (let attempt = 0; ; attempt++) {
      await rateLimit();
      const res = await doFetch(url, { headers: { "User-Agent": deps.userAgent, ...deps.headers } });
      if (res.ok) {
        const body = await res.text();
        await deps.cache?.set(url, body, now());
        return body;
      }
      if (res.status === 404) return undefined;
      const rateLimited = res.status === 429 || (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0");
      const retryable = rateLimited || res.status >= 500;
      if (!retryable || attempt >= deps.maxRetries) {
        throw deps.makeError(`request failed with status ${res.status}`);
      }
      const retryAfter = Number(res.headers.get("retry-after"));
      await sleep(retryAfter > 0 ? retryAfter * 1000 : deps.backoffBaseMs * 2 ** attempt);
    }
  };
}
