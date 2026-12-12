import { INDUSTRY_LABELS, RANK_CONFIG, type Industry } from "@/config/industries";
import { formatMix, mixToWeights, type Mix } from "@/rank/mix";
import type { Weights } from "@/rank/rank";
import { readerRanked, type ReaderRanking, type Since } from "@/rank/top";
import type { Item } from "@/store/types";
import { keepSlots, type TodayRow } from "@/app/today-view";

/** Explore's time filters, in button order. */
export const EXPLORE_TIMES = [
  { since: "week", label: "This week" },
  { since: "month", label: "This month" },
  { since: "any", label: "All time" },
] as const satisfies readonly { since: Since; label: string }[];

/** The time filter Explore opens on; it needs no `since` in the link. */
export const DEFAULT_SINCE: Since = "month";

/** The time filter in Explore's `since` parameter; anything else means this month. */
export const parseExploreSince = (raw: unknown): Since => (raw === "week" || raw === "any" ? raw : DEFAULT_SINCE);

export type TimeFilter = {
  label: string;
  pressed: boolean;
  /** The `since` value the button sends; none for this month, the default. */
  value?: Since;
};

/** Explore's time buttons: This week, This month, All time. */
export function timeFilters(active: Since): TimeFilter[] {
  return EXPLORE_TIMES.map((t) => ({ label: t.label, pressed: t.since === active, value: t.since === DEFAULT_SINCE ? undefined : t.since }));
}

/** Rows Explore shows at first, and how many more "Show 20 more" adds. */
export const PAGE_SIZE = 20;
/** The most rows Explore shows, however far the link's `limit` asks. */
export const MAX_ROWS = 200;

/** How many rows to show from the link's `limit`: a whole number of pages, from one page up to MAX_ROWS. */
export function parseLimit(raw: unknown): number {
  const n = typeof raw === "string" && /^\d{1,4}$/.test(raw) ? Number(raw) : PAGE_SIZE;
  return Math.min(MAX_ROWS, Math.max(PAGE_SIZE, Math.ceil(n / PAGE_SIZE) * PAGE_SIZE));
}

/** How long a paper marked Not for me keeps its slot in Explore, with Undo. */
export const UNDO_MINUTES = 10;

/** The time after which a hide still shows Undo in place (ISO). */
export const undoSince = (now: Date): string => new Date(now.getTime() - UNDO_MINUTES * 60 * 1000).toISOString();

/** The weights a mix ranks by; without one, the official weights. */
export const weightsOf = (mix: Mix | undefined, defaults: Weights = RANK_CONFIG.weights): Weights => (mix ? mixToWeights(mix, defaults) : defaults);

/**
 * Explore's rows: `items` (already narrowed to the time filter) in the reader's order, at most `limit`.
 * Papers in `reader.hidden` stay out, except those hidden just now (`hiddenNow`), which keep their slot with
 * Undo. `total` counts the papers the list holds, so the page knows whether there are more.
 */
export function exploreList(
  items: readonly Item[],
  reader: ReaderRanking,
  hiddenNow: ReadonlySet<string>,
  limit: number,
): { rows: TodayRow[]; total: number } {
  return keepSlots((hidden) => readerRanked(items, { ...reader, hidden }), reader.hidden, hiddenNow, limit);
}

/** What Explore's link holds: the filters, the mix and how many rows. Only what differs from the defaults is written. */
export type ExploreState = { industry?: Industry; since: Since; mix?: Mix; limit: number };

/** The link to Explore in a given state. */
export function exploreHref(state: ExploreState): string {
  const q = new URLSearchParams();
  if (state.industry) q.set("industry", state.industry);
  if (state.since !== DEFAULT_SINCE) q.set("since", state.since);
  if (state.mix) q.set("mix", formatMix(state.mix));
  if (state.limit > PAGE_SIZE) q.set("limit", String(state.limit));
  const s = q.toString().replaceAll("%2C", ",");
  return s ? `/explore?${s}` : "/explore";
}

/**
 * The link's values a filter form sends along as hidden fields, so pressing one filter keeps the other and the
 * mix. `without` is the form's own filter; the row count starts again from one page.
 */
export function keptFields(state: ExploreState, without: "industry" | "since"): [string, string][] {
  const href = exploreHref({ ...state, limit: PAGE_SIZE, ...(without === "industry" ? { industry: undefined } : { since: DEFAULT_SINCE }) });
  return [...new URLSearchParams(href.split("?")[1] ?? "")];
}

/** The link behind "Show 20 more", or none when every paper is shown or the cap is reached. */
export function moreHref(state: ExploreState, total: number): string | undefined {
  if (total <= state.limit || state.limit >= MAX_ROWS) return undefined;
  return exploreHref({ ...state, limit: state.limit + PAGE_SIZE });
}

const noun = (n: number) => (n === 1 ? "paper" : "papers");

const timeWords: Record<Since, string> = { week: "this week", month: "this month", any: "from any time" };

/** The line under Explore's heading. */
export function exploreCount(total: number, since: Since, industry: Industry | undefined, personal: boolean): string {
  const where = industry ? ` in ${INDUSTRY_LABELS[industry]}` : "";
  return `${total} ${noun(total)}${where} ${timeWords[since]}, ${personal ? "ranked for you" : "best first"}`;
}

/** What Explore says when the filters leave nothing. */
export function exploreEmpty(since: Since, industry: Industry | undefined): string {
  const where = industry ? ` in ${INDUSTRY_LABELS[industry]}` : "";
  return since === "any" ? `No judged papers${where} yet` : `No papers${where} ${timeWords[since]}`;
}
