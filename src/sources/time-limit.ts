/** The time ran out before the work was done. */
export class TimeLimitError extends Error {}

export type TimeLimit = {
  /** Aborts when the time is up. Unset when there is no limit. */
  signal?: AbortSignal;
  /** Whether a wait would end before the time is up. A wait that doesn't fit isn't worth starting. */
  fits: (waitMs: number) => boolean;
};

/**
 * Runs `work`, with its waits and retries, for at most `maxMs`; then aborts it and throws. Without `maxMs` there is no limit.
 * Used where a reader is waiting: for OpenAlex (polite-fetch.ts) and for the model (judge/model.ts).
 */
export async function withTimeLimit<T>(
  maxMs: number | undefined,
  work: (limit: TimeLimit) => Promise<T>,
  now: () => number = Date.now,
): Promise<T> {
  if (maxMs === undefined) return work({ fits: () => true });
  const controller = new AbortController();
  const deadline = now() + maxMs;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // a race, so work that ignores the signal can't hold the reader up either
  const timeUp = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const error = new TimeLimitError(`no full answer within ${maxMs} ms`);
      reject(error);
      controller.abort(error);
    }, maxMs);
  });
  try {
    return await Promise.race([work({ signal: controller.signal, fits: (waitMs) => now() + waitMs < deadline }), timeUp]);
  } finally {
    clearTimeout(timer);
  }
}
