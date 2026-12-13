import { RANK_CONFIG } from "@/config/industries";
import type { Item, RankedItem } from "@/store/types";
import type { Weights } from "./rank";
import { readerRanked, type ReaderRanking } from "./top";

/** The most items Today shows. */
export const TODAY_SIZE = 10;

/**
 * How many days before the latest day Today may fill from, when that day has fewer than TODAY_SIZE items (#155).
 * Kept here, not in config, as it changes no judging.
 */
export const FILL_DAYS = 7;

/**
 * Items judged after this time (ISO) were judged on the day of `judgedAt` or later: the last millisecond
 * before that day's midnight, so an item judged at midnight itself counts. Days are the laptop's own, as
 * the status line and the autopilot use.
 */
export function dayCutoff(judgedAt: string): string {
  const at = new Date(judgedAt);
  return new Date(new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime() - 1).toISOString();
}

/** Like dayCutoff, for the day `days` calendar days before the day of `judgedAt`. */
export function daysBeforeCutoff(judgedAt: string, days: number): string {
  const at = new Date(judgedAt);
  return new Date(new Date(at.getFullYear(), at.getMonth(), at.getDate() - days).getTime() - 1).toISOString();
}

/**
 * Today's items: those judged on the latest day any of `items` was judged, in the reader's order, best first.
 * When that day has fewer than `size`, the best from the `fillDays` days before it follow: newest day first,
 * best first within a day (#155). At most `size` in all. `items` holds every industry: the day is worked out
 * before `reader.industry` narrows the list, so an industry can have nothing on the latest day and only
 * earlier papers. `total` is how many items from the latest day qualified before the cut to `size`, and
 * `judgedAt` when the latest of `items` was judged (none when nothing is judged).
 */
export function todayItems(
  items: readonly Item[],
  reader: ReaderRanking = {},
  defaults: Weights = RANK_CONFIG.weights,
  size: number = TODAY_SIZE,
  fillDays: number = FILL_DAYS,
): { items: RankedItem[]; total: number; judgedAt?: string } {
  let judgedAt: string | undefined;
  for (const i of items) if (i.judgedAt !== undefined && (judgedAt === undefined || i.judgedAt > judgedAt)) judgedAt = i.judgedAt;
  if (judgedAt === undefined) return { items: [], total: 0 };
  const cutoff = dayCutoff(judgedAt);
  const earliest = daysBeforeCutoff(judgedAt, fillDays);
  const latest = readerRanked(
    items.filter((i) => i.judgedAt !== undefined && i.judgedAt > cutoff),
    reader,
    defaults,
  );
  const want = Math.max(0, size);
  const earlier =
    latest.length >= want
      ? []
      : readerRanked(
          items.filter((i) => i.judgedAt !== undefined && i.judgedAt <= cutoff && i.judgedAt > earliest),
          reader,
          defaults,
        )
          // a stable sort keeps best first within each day
          .map((i) => ({ i, day: dayCutoff(i.judgedAt!) }))
          .sort((a, b) => (a.day === b.day ? 0 : a.day > b.day ? -1 : 1))
          .map(({ i }) => i);
  const chosen = [...latest, ...earlier].slice(0, want).map((i, n) => ({ ...i, rank: n + 1 }));
  return { items: chosen, total: latest.length, judgedAt };
}
