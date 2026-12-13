import { INDUSTRIES, type Industry } from "@/config/industries";
import type { Item } from "@/store/types";

/** Fixed, so the same papers come back on every run. */
const SEED = 137;

/** A small seeded random number generator (mulberry32): the same seed gives the same numbers, 0 to 1. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Pick `size` judged items spread across the configured industries, taking one industry at a time
 * like `samplePapers`, but in a seeded random order rather than newest first. An item in several
 * industries is used once; items in `exclude` (the eval papers) never. The same store gives the same items.
 */
export function sampleItems(items: readonly Item[], exclude: ReadonlySet<string>, size: number): Item[] {
  const random = seeded(SEED);
  const queues = (Object.keys(INDUSTRIES) as Industry[]).map((industry) => {
    const queue = items
      .filter((i) => !exclude.has(i.paper.id) && i.paper.categories.some((c) => (INDUSTRIES[industry] as readonly string[]).includes(c)))
      .sort((a, b) => a.paper.id.localeCompare(b.paper.id));
    // Fisher-Yates shuffle
    for (let k = queue.length - 1; k > 0; k--) {
      const j = Math.floor(random() * (k + 1));
      [queue[k], queue[j]] = [queue[j]!, queue[k]!];
    }
    return queue;
  });
  const picked = new Map<string, Item>();
  while (picked.size < size && queues.some((q) => q.length > 0)) {
    for (const q of queues) {
      while (q[0] && picked.has(q[0].paper.id)) q.shift();
      const next = q.shift();
      if (next && picked.size < size) picked.set(next.paper.id, next);
    }
  }
  return [...picked.values()];
}
