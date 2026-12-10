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
