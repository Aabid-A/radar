import { categoriesFor, RANK_CONFIG, type Industry } from "@/config/industries";
import { TODAY_VISIT_KEY, type Item, type RankedItem, type Visit } from "@/store/types";
import { mixToWeights, type Mix } from "./mix";
import { byScore, combinedScore, type Weights } from "./rank";
import { newCutoff } from "./visits";

export { TODAY_VISIT_KEY };

/** The most items Today shows. */
export const TODAY_SIZE = 10;
/** How far back a first Today visit looks. */
export const FIRST_VISIT_DAYS = 7;

/** The time after which items count for Today: the end of the previous visit, else 7 days back. */
export function todayCutoff(visit: Visit | undefined, now: Date): string {
  return newCutoff(visit, now) ?? new Date(now.getTime() - FIRST_VISIT_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

export type TodayReader = {
  /** The reader's previous Today visit record, before the current page view. */
  visit?: Visit;
  /** Paper id -> net thumbs from every reader (as the top lists use). */
  feedback?: ReadonlyMap<string, number>;
  /** Personal ranking boost (paper id -> points). */
  boost?: ReadonlyMap<string, number>;
  mix?: Mix | null;
  /** Ids of papers the reader marked Not for me. */
  hidden?: ReadonlySet<string>;
  /** Narrows Today to one industry. */
  industry?: Industry;
};

/**
 * Today's items: judged after the end of the previous Today visit (the past 7 days on a first visit), from
 * every industry or just `industry`, without hidden items, best first by the reader's mix, thumbs and
 * personal ranking, at most `size`. `newCount` is how many items qualified before the cut to `size`, so
 * the page can say "Nothing new since your last visit" at 0.
 */
export function todayItems(
  items: readonly Item[],
  now: Date,
  reader: TodayReader = {},
  defaults: Weights = RANK_CONFIG.weights,
  size: number = TODAY_SIZE,
): { items: RankedItem[]; newCount: number } {
  const cutoff = todayCutoff(reader.visit, now);
  const categories = reader.industry ? new Set(categoriesFor([reader.industry])) : undefined;
  const weights = reader.mix ? mixToWeights(reader.mix, defaults) : defaults;
  const scored = items
    .filter(
      (i) =>
        i.judgedAt !== undefined &&
        i.judgedAt > cutoff &&
        !reader.hidden?.has(i.paper.id) &&
        (!categories || i.paper.categories.some((c) => categories.has(c))),
    )
    .map((i) => ({
      ...i,
      combined:
        combinedScore(i.judged, weights) +
        RANK_CONFIG.feedbackWeight * (reader.feedback?.get(i.paper.id) ?? 0) +
        (reader.boost?.get(i.paper.id) ?? 0),
    }))
    .sort(byScore);
  return { items: scored.slice(0, Math.max(0, size)).map((i, n) => ({ ...i, rank: n + 1 })), newCount: scored.length };
}
