// Shared by every source adapter: cache, minimum interval between requests, back-off on 429 and 5xx.
// No personal details in the User-Agent (see CODING_STANDARDS.md).
import { TimeLimitError, withTimeLimit, type TimeLimit } from "./time-limit";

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

type Requester = <T>(url: string, read: (res: Response) => Promise<T>) => Promise<T | undefined>;

/** The shared part: one rate limit per fetcher, retries with back-off, and the time limit. `undefined` on a 404. */
function createRequester(deps: Omit<PoliteFetchDeps, "cache" | "cacheTtlMs">): Requester {
  const doFetch = deps.fetch ?? fetch;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? Date.now;
  let lastRequestAt = -Infinity;

  async function rateLimit() {
    const wait = lastRequestAt + deps.minRequestIntervalMs - now();
    if (wait > 0) await sleep(wait);
    lastRequestAt = now();
  }

  async function request<T>(url: string, read: (res: Response) => Promise<T>, { signal, fits }: TimeLimit): Promise<T | undefined> {
    for (let attempt = 0; ; attempt++) {
      await rateLimit();
      // With a signal, retries are real on a page: without one, Next.js answers a repeated fetch with the first reply.
      const res = await doFetch(url, { headers: { "User-Agent": deps.userAgent, ...deps.headers }, signal });
      if (res.ok) return read(res);
      if (res.status === 404) return undefined;
      const rateLimited = res.status === 429 || (res.status === 403 && res.headers.get("x-ratelimit-remaining") === "0");
      const retryable = rateLimited || res.status >= 500;
      const retryAfter = Number(res.headers.get("retry-after"));
      const wait = retryAfter > 0 ? retryAfter * 1000 : deps.backoffBaseMs * 2 ** attempt;
      if (!retryable || attempt >= deps.maxRetries || !fits(wait)) {
        throw deps.makeError(`request failed with status ${res.status}`);
      }
      await sleep(wait);
    }
  }

  return async (url, read) => {
    try {
      return await withTimeLimit(deps.maxTotalMs, (limit) => request(url, read, limit), now);
    } catch (e) {
      if (e instanceof TimeLimitError) throw deps.makeError(`request got ${e.message}`);
      throw e;
    }
  };
}

/** Returns the body text, or `undefined` when the server answers 404. */
export function createPoliteFetcher(deps: PoliteFetchDeps) {
  const now = deps.now ?? Date.now;
  const request = createRequester(deps);
  return async function getText(url: string): Promise<string | undefined> {
    const cached = await deps.cache?.get(url);
    if (cached && now() - cached.storedAt < deps.cacheTtlMs) return cached.body;
    return request(url, async (res) => {
      const body = await res.text();
      await deps.cache?.set(url, body, now());
      return body;
    });
  };
}

/**
 * Returns the body as bytes, or `undefined` on a 404, for files such as PDFs. No response cache: the caller keeps
 * the file (src/pdf/pdf-files.ts). A body over `maxBytes` is refused.
 */
export function createPoliteByteFetcher(deps: Omit<PoliteFetchDeps, "cache" | "cacheTtlMs"> & { maxBytes: number }) {
  const request = createRequester(deps);
  const tooLarge = () => deps.makeError(`file is larger than ${deps.maxBytes} bytes`);
  return (url: string): Promise<Uint8Array | undefined> =>
    request(url, async (res) => {
      if (Number(res.headers.get("content-length")) > deps.maxBytes) throw tooLarge();
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.byteLength > deps.maxBytes) throw tooLarge();
      return bytes;
    });
}
