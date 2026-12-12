import { RANK_CONFIG } from "@/config/industries";
import type { Item, RankedItem } from "@/store/types";
import type { Weights } from "./rank";
import { readerRanked, type ReaderRanking } from "./top";

/** The most items Today shows. */
export const TODAY_SIZE = 10;

/**
 * Items judged after this time (ISO) were judged on the day of `judgedAt` or later: the last millisecond
 * before that day's midnight, so an item judged at midnight itself counts. Days are the laptop's own, as
 * the status line and the autopilot use.
 */
export function dayCutoff(judgedAt: string): string {
  const at = new Date(judgedAt);
  return new Date(new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() - 1).toISOString();
}

/**
 * Today's items: those judged on the latest day any of `items` was judged, in the reader's order, best first,
 * at most `size`. `items` holds every industry: the day is worked out before `reader.industry` narrows the
 * list, so an industry can be empty on a day another isn't. `total` is how many items qualified before the
 * cut to `size`, and `judgedAt` when the latest of `items` was judged (none when nothing is judged).
 */
export function todayItems(
  items: readonly Item[],
  reader: ReaderRanking = {},
  defaults: Weights = RANK_CONFIG.weights,
  size: number = TODAY_SIZE,
): { items: RankedItem[]; total: number; judgedAt?: string } {
  let judgedAt: string | undefined;
  for (const i of items) if (i.judgedAt !== undefined && (judgedAt === undefined || i.judgedAt > judgedAt)) judgedAt = i.judgedAt;
  if (judgedAt === undefined) return { items: [], total: 0 };
  const cutoff = dayCutoff(judgedAt);
  const ranked = readerRanked(
    items.filter((i) => i.judgedAt !== undefined && i.judgedAt > cutoff),
    reader,
    defaults,
  );
  return { items: ranked.slice(0, Math.max(0, size)), total: ranked.length, judgedAt };
}
