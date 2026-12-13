import { onRankScale, RANK_SCALE } from "@/rank/scale";
import { MAX_LEVEL } from "@/rank/view";
import type { Judged, ScoreScale } from "@/store/types";

/** First author, plus "et al." when there are more than two; both names when there are two. */
export function authorLine(authors: string[]): string {
  if (authors.length > 2) return `${authors[0]} et al.`;
  return authors.join(", ");
}

/** A briefing week as people say it: "2026-12-07" -> "7 Dec 2026". */
export function formatWeek(week: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${week}T00:00:00Z`));
}

/** A paper's publication date from its ISO timestamp, e.g. "8 Dec 2026" (UTC, as arXiv dates it). */
export const formatPublished = (publishedAt: string): string => formatWeek(publishedAt.slice(0, 10));

/**
 * The scale a briefing's limits speak: 1-5 when every paper in it is still on 1-5, else the judge's 1-10
 * (ADR 0013). A briefing mixing both compares them on the same 1-10 range, so it speaks 1-10.
 */
export function briefingScale(items: readonly { judged: Pick<Judged, "scale"> }[]): ScoreScale {
  return items.length > 0 && items.every((i) => i.judged.scale === 5) ? 5 : RANK_SCALE;
}

/**
 * The choices of a limit, from no limit down. Their values are the levels 1-5 that links and saved views carry; on
 * 1-10 each is labelled with the highest whole score it keeps (level 4 keeps up to 7.75, so "7 of 10").
 */
export function limitChoices(scale: ScoreScale): { value: number; label: string }[] {
  return Array.from({ length: MAX_LEVEL }, (_, k) => MAX_LEVEL - k).map((value) => ({
    value,
    label: value === MAX_LEVEL ? "No limit" : `${scale === MAX_LEVEL ? value : Math.floor(onRankScale(value, MAX_LEVEL) + 1e-9)} of ${scale}`,
  }));
}
