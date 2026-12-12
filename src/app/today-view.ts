import { INDUSTRIES, INDUSTRY_LABELS, RANK_CONFIG, type Industry } from "@/config/industries";
import { isIndustry, overallDots, overallLabel, type Weights } from "@/rank/rank";
import { industriesOf } from "@/rank/search";
import type { RankedItem } from "@/store/types";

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

/** The line under the heading. `firstVisit`: there is no previous visit, so Today shows the past 7 days. */
export function countLine(newCount: number, firstVisit: boolean): string {
  return firstVisit ? `${newCount} ${noun(newCount)} from the past 7 days, best first` : `${newCount} new ${noun(newCount)} since your last visit, best first`;
}

/** What Today says when its list is empty. */
export function emptyLine(firstVisit: boolean, industry: Industry | undefined): string {
  const where = industry ? ` in ${INDUSTRY_LABELS[industry]}` : "";
  return firstVisit ? `Nothing${where} from the past 7 days` : `Nothing new${where} since your last visit`;
}

const dayKey = (d: Date, timeZone?: string) => new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).format(d);

/** The date above Today's heading: "Saturday 12 December". */
export const formatDay = (now: Date, timeZone?: string): string =>
  new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone }).format(now);

/** When the data last changed, from the latest judged item: "Updated today at 06:31", "Updated yesterday at 06:31", "Updated 9 December at 06:31". */
export function formatUpdated(judgedAt: string, now: Date, timeZone?: string): string {
  const at = new Date(judgedAt);
  const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone }).format(at);
  const day = dayKey(at, timeZone);
  const when =
    day === dayKey(now, timeZone)
      ? "today"
      : day === dayKey(new Date(now.getTime() - 24 * 60 * 60 * 1000), timeZone)
        ? "yesterday"
        : new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone }).format(at);
  return `Updated ${when} at ${time}`;
}
