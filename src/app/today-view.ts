import { INDUSTRIES, INDUSTRY_LABELS, RANK_CONFIG, type Industry } from "@/config/industries";
import { isIndustry, overallDots, overallLabel, type Weights } from "@/rank/rank";
import { industriesOf } from "@/rank/search";
import type { Taste } from "@/rank/similar";
import { FIRST_VISIT_DAYS, TODAY_SIZE, todayItems, type TodayReader } from "@/rank/today";
import type { Item, RankedItem } from "@/store/types";

/** The industry asked for in Today's `industry` parameter; anything else means all industries. */
export const parseIndustry = (raw: unknown): Industry | undefined => (typeof raw === "string" && isIndustry(raw) ? raw : undefined);

export type TodayFilter = {
  label: string;
  pressed: boolean;
  /** The `industry` value the button sends; none for All, and none for the pressed industry, so pressing it again goes back to All. */
  value?: Industry;
};

/** Today's filter buttons: All, then one per industry. */
export function todayFilters(active: Industry | undefined): TodayFilter[] {
  return [
    { label: "All", pressed: active === undefined },
    ...(Object.keys(INDUSTRIES) as Industry[]).map((i) => ({ label: INDUSTRY_LABELS[i], pressed: active === i, value: active === i ? undefined : i })),
  ];
}

export type TodayRow = { item: RankedItem; undo: boolean };

/**
 * Today's rows. A paper the reader marked Not for me during this visit (`hiddenNow`: hidden after the
 * previous visit ended, see todayCutoff) keeps its slot and shows Undo, so a slip costs nothing; papers in
 * `reader.hidden` hidden before that stay out. `newCount` counts every paper judged since the cutoff that
 * isn't hidden, and `shown` how many of those have a row.
 */
export function todayList(
  items: readonly Item[],
  now: Date,
  reader: TodayReader,
  hiddenNow: ReadonlySet<string>,
  size: number = TODAY_SIZE,
): { rows: TodayRow[]; newCount: number; shown: number } {
  const { rows, total } = keepSlots((hidden) => todayItems(items, now, { ...reader, hidden }, RANK_CONFIG.weights, Infinity).items, reader.hidden, hiddenNow, size);
  return { rows, newCount: total, shown: rows.filter((r) => !r.undo).length };
}

/**
 * The first `size` rows of a reader's list, where a paper hidden just now (`hiddenNow`) keeps its slot and
 * shows Undo, and the rest of `hidden` stays out. `rank` orders the list without the papers it is given.
 * `total` counts every paper that isn't hidden, with or without a row.
 */
export function keepSlots(
  rank: (hidden: ReadonlySet<string>) => RankedItem[],
  hidden: ReadonlySet<string> | undefined,
  hiddenNow: ReadonlySet<string>,
  size: number,
): { rows: TodayRow[]; total: number } {
  const ranked = rank(new Set([...(hidden ?? [])].filter((id) => !hiddenNow.has(id))));
  return {
    rows: ranked.slice(0, Math.max(0, size)).map((item) => ({ item, undo: hiddenNow.has(item.paper.id) })),
    total: ranked.filter((i) => !hiddenNow.has(i.paper.id)).length,
  };
}

/**
 * The papers hidden during this visit: hidden after the cutoff and new since it, so on Today right now. A
 * paper the previous visit showed is never new again, so on the next visit it is just hidden.
 */
export function hiddenThisVisit(hiddenSinceCutoff: Iterable<string>, candidates: readonly Item[]): Set<string> {
  const ids = new Set(candidates.map((i) => i.paper.id));
  return new Set([...hiddenSinceCutoff].filter((id) => ids.has(id)));
}

/**
 * The reader's taste and the thumbs totals without what this visit's Not for me presses added, so a hidden
 * row keeps the slot it had and nothing else moves until the next visit. Only a thumbs-down given after the
 * cutoff (`freshDown`) came from the press; an older one stays. It counts in the totals only for a signed-in
 * reader (`inTotals`), as feedbackTotals leaves anonymous browsers out.
 */
export function beforeHiding(
  taste: Taste,
  feedback: ReadonlyMap<string, number>,
  hiddenNow: ReadonlySet<string>,
  freshDown: ReadonlySet<string>,
  inTotals: boolean,
): { taste: Taste; feedback: Map<string, number> } {
  const added = new Set([...hiddenNow].filter((id) => freshDown.has(id)));
  const totals = new Map(feedback);
  if (inTotals) for (const id of added) if (totals.has(id)) totals.set(id, totals.get(id)! + 1);
  return { taste: { liked: taste.liked, disliked: taste.disliked.filter((p) => !added.has(p.id)) }, feedback: totals };
}

/**
 * What a Today row shows beside the title: the paper's industries, and its overall score as dots. The dots
 * come from the same combined score the list is ordered by (personal boost and thumbs included), so they
 * never disagree with the order.
 */
export function rowFacts(item: RankedItem, weights: Weights = RANK_CONFIG.weights): { industry: string; dots: number; dotsLabel: string } {
  const dots = overallDots(item.combined, weights);
  return { industry: industriesOf(item.paper.categories).map((i) => INDUSTRY_LABELS[i]).join(" · "), dots, dotsLabel: `Overall score ${overallLabel(dots)}` };
}

const noun = (n: number) => (n === 1 ? "paper" : "papers");

/** The time Today covers. `firstVisit`: there is no previous visit, so Today goes back 7 days. */
const period = (firstVisit: boolean) => (firstVisit ? `in the past ${FIRST_VISIT_DAYS} days` : "since your last visit");

/**
 * The line under the heading. It counts papers by when they were judged, not published. When some of them
 * have no row it says how many show; hidden papers are in neither number.
 */
export function countLine({ newCount, shown }: { newCount: number; shown: number }, firstVisit: boolean): string {
  const judged = `${newCount} ${noun(newCount)} judged ${period(firstVisit)}`;
  return newCount > shown && shown > 0 ? `Top ${shown} of ${judged}` : `${judged}, best first`;
}

/** What Today says when its list is empty. */
export function emptyLine(firstVisit: boolean, industry: Industry | undefined): string {
  const where = industry ? ` in ${INDUSTRY_LABELS[industry]}` : "";
  return `Nothing judged${where} ${period(firstVisit)}`;
}

/** The date above Today's heading: "Saturday 12 December". */
export const formatDay = (now: Date, timeZone?: string): string =>
  new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone }).format(now);
