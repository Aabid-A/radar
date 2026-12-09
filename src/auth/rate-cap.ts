import type { Store } from "@/store/types";

/**
 * True while `scope` has had fewer than `max` attempts in the current fixed window of `windowMs`.
 * Each call counts as an attempt, allowed or not.
 */
export async function underCap(store: Store, scope: string, max: number, windowMs: number, now: Date): Promise<boolean> {
  const window = Math.floor(now.getTime() / windowMs);
  const n = await store.countAttempt(`${scope}:${window}`, new Date((window + 1) * windowMs));
  return n <= max;
}
