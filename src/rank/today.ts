import { RANK_CONFIG } from "@/config/industries";
import type { Item, RankedItem, Visit } from "@/store/types";
import type { Weights } from "./rank";
import { readerRanked, type ReaderRanking } from "./top";
import { newCutoff } from "./visits";

/** The most items Today shows. */
export const TODAY_SIZE = 10;
/** How far back a first Today visit looks. */
export const FIRST_VISIT_DAYS = 7;

/** The time after which items count for Today: the end of the previous visit, else 7 days back. */
export function todayCutoff(visit: Visit | undefined, now: Date): string {
  return newCutoff(visit, now) ?? new Date(now.getTime() - FIRST_VISIT_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

export type TodayReader = ReaderRanking & {
  /** The reader's previous Today visit record, before the current page view. */
  visit?: Visit;
};

/**
 * Today's items: judged after the end of the previous Today visit (the past 7 days on a first visit), from
 * every industry or just `industry`, without hidden items, best first by the reader's mix, thumbs and
 * personal ranking, at most `size`. `newCount` is how many items qualified before the cut to `size`, so
 * the page can say "Nothing judged since your last visit" at 0.
 */
export function todayItems(
  items: readonly Item[],
  now: Date,
  reader: TodayReader = {},
  defaults: Weights = RANK_CONFIG.weights,
  size: number = TODAY_SIZE,
): { items: RankedItem[]; newCount: number } {
  const cutoff = todayCutoff(reader.visit, now);
  const ranked = readerRanked(
    items.filter((i) => i.judgedAt !== undefined && i.judgedAt > cutoff),
    reader,
    defaults,
  );
  return { items: ranked.slice(0, Math.max(0, size)), newCount: ranked.length };
}
