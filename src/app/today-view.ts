import { INDUSTRIES, INDUSTRY_LABELS, RANK_CONFIG, type Industry } from "@/config/industries";
import { isIndustry, overallScore, type Weights } from "@/rank/rank";
import { industriesOf } from "@/rank/search";
import type { Taste } from "@/rank/similar";
import { dayCutoff, TODAY_SIZE, todayItems } from "@/rank/today";
import type { ReaderRanking } from "@/rank/top";
import type { Paper } from "@/sources/arxiv/types";
import type { Item, RankedItem } from "@/store/types";
import { dayWord } from "./updated";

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

/** A row on Today. `day` is set on a paper that fills in from an earlier day: that day, in rowDay's words. */
export type TodayListRow = TodayRow & { day?: string };

/**
 * Today's rows and the numbers above them. `day` is the latest day, in the status line's words, or none before
 * any paper is judged. `total` counts every paper judged that day that isn't hidden, `shown` how many of those
 * have a row, `filled` how many rows fill in from earlier days, and `hidden` how many papers of the latest day
 * the reader hid, with or without Undo. Rows with Undo are in neither `shown` nor `filled`.
 */
export type TodayList = { rows: TodayListRow[]; total: number; shown: number; filled: number; hidden: number; day?: string };

/**
 * Today's list from `items`: the papers judged on the latest day, then, when that day is short, the best from
 * the days before it (see todayItems). A paper the reader marked Not for me just now (`hiddenNow`) keeps its
 * slot and shows Undo, so a slip costs nothing; the others in `reader.hidden` stay out.
 */
export function todayList(items: readonly Item[], now: Date, reader: ReaderRanking, hiddenNow: ReadonlySet<string>, size: number = TODAY_SIZE): TodayList {
  const ranked = (hidden: ReadonlySet<string>) => todayItems(items, { ...reader, hidden }, RANK_CONFIG.weights, Infinity);
  const all = ranked(new Set());
  if (all.judgedAt === undefined) return { rows: [], total: 0, shown: 0, filled: 0, hidden: 0 };
  const cutoff = dayCutoff(all.judgedAt);
  const total = ranked(reader.hidden ?? new Set()).total;
  const rows = keepSlots((hidden) => ranked(hidden).items, reader.hidden, hiddenNow, size).rows.map(
    (r): TodayListRow => (r.item.judgedAt! > cutoff ? r : { ...r, day: rowDay(new Date(r.item.judgedAt!), now) }),
  );
  return {
    rows,
    total,
    shown: rows.filter((r) => !r.undo && r.day === undefined).length,
    filled: rows.filter((r) => !r.undo && r.day !== undefined).length,
    hidden: all.total - total,
    day: dayWord(new Date(all.judgedAt), now),
  };
}

/** Whole calendar days on the laptop's clock from the day of `at` to the day of `now`. */
const daysAgo = (at: Date, now: Date) =>
  Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(at.getFullYear(), at.getMonth(), at.getDate())) / 86_400_000);

/** The day a filling-in paper was judged, for its row: "yesterday", "Thursday" within the week, else "3 December". */
export function rowDay(at: Date, now: Date): string {
  const gap = daysAgo(at, now);
  if (gap <= 0) return "today";
  if (gap === 1) return "yesterday";
  if (gap < 7) return new Intl.DateTimeFormat("en-GB", { weekday: "long" }).format(at);
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long" }).format(at);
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
 * The reader's taste and the thumbs totals without what the latest Not for me presses added, so a hidden row
 * keeps the slot it had and nothing else moves while Undo shows. Only a thumbs-down given in that time
 * (`freshDown`) came from the press; an older one stays. It counts in the totals only for a signed-in
 * reader (`inTotals`), as feedbackTotals leaves anonymous browsers out. `likedBefore` holds the papers the
 * store says were liked before the press (likedBeforeHiding); the press made them disliked, so they go back to
 * the liked papers: a liked paper gets no lift from liked ones (#136), and its neighbours keep theirs.
 */
export function beforeHiding(
  taste: Taste,
  feedback: ReadonlyMap<string, number>,
  hiddenNow: ReadonlySet<string>,
  freshDown: ReadonlySet<string>,
  inTotals: boolean,
  likedBefore: readonly Paper[],
): { taste: Taste; feedback: Map<string, number> } {
  const added = new Set([...hiddenNow].filter((id) => freshDown.has(id)));
  const totals = new Map(feedback);
  if (inTotals) for (const id of added) if (totals.has(id)) totals.set(id, totals.get(id)! + 1);
  const liked = new Set(taste.liked.map((p) => p.id));
  const back = likedBefore.filter((p) => added.has(p.id) && !liked.has(p.id));
  return { taste: { liked: [...taste.liked, ...back], disliked: taste.disliked.filter((p) => !added.has(p.id)) }, feedback: totals };
}

/**
 * What a row on Today and Explore shows beside the title: the paper's industries, and its overall score from
 * 0 to 100. The score comes from the same combined score the list is ordered by (personal boost and thumbs
 * included), so it never disagrees with the order.
 */
export function rowFacts(item: RankedItem, weights: Weights = RANK_CONFIG.weights): { industry: string; score: number } {
  return { industry: industriesOf(item.paper.categories).map((i) => INDUSTRY_LABELS[i]).join(" · "), score: overallScore(item.combined, weights) };
}

const noun = (n: number) => (n === 1 ? "paper" : "papers");

/** Whether the line under the heading has something true to say: a paper from the latest day or one filling in, not only an Undo row. */
export const hasCount = ({ total, filled }: Pick<TodayList, "total" | "filled">): boolean => total > 0 || filled > 0;

/**
 * The line under the heading. It counts papers by when they were judged, not published. When some of them
 * have no row it says how many show; hidden papers are in neither number. When rows fill in from earlier
 * days it says how many, after what the latest day has (or why it has none).
 */
export function countLine(
  { total, shown, filled = 0, hidden = 0 }: { total: number; shown: number; filled?: number; hidden?: number },
  day: string,
  industry?: Industry,
): string {
  const judged = `${total} ${noun(total)} judged ${day}`;
  if (filled > 0) {
    const earlier = `${filled} from earlier days`;
    return total > 0 ? `${judged}, then ${earlier}` : `${emptyLine({ day, hidden }, industry)}: ${filled} ${noun(filled)} from earlier days`;
  }
  return total > shown && shown > 0 ? `Top ${shown} of ${judged}` : `${judged}, best first`;
}

/** What Today says when its list is empty: nothing was judged that day (or ever), or the reader hid all of it. */
export function emptyLine({ day, hidden }: { day?: string; hidden: number }, industry: Industry | undefined): string {
  const where = industry ? ` in ${INDUSTRY_LABELS[industry]}` : "";
  if (day === undefined) return `Nothing${where} judged yet`;
  return hidden > 0 ? `You marked every paper${where} judged ${day} Not for me` : `Nothing${where} judged ${day}`;
}

/** The date above Today's heading: "Saturday 12 December". */
export const formatDay = (now: Date, timeZone?: string): string =>
  new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone }).format(now);
