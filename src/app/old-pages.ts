import { isIndustry, isWeek } from "@/rank/rank";
import { parseMix } from "@/rank/mix";
import { sinceDate, type Since } from "@/rank/top";
import { exploreHref, PAGE_SIZE } from "@/app/explore/explore-view";
import { paperPath, idFromSegments } from "@/app/paper/path";

/**
 * Where an old personal-mode address lands now that Today, Explore and the paper page replace the industry
 * pages, search and Learn (ADR 0007): the new address, or undefined to leave the request alone. Hosted mode
 * never calls this; it keeps every one of these pages.
 *
 * - `/briefing/<industry>` → Explore with that industry. The industry page's `since` maps to Explore's: none or
 *   `any` → All time (the industry page's default), `month` → This month, `week` and `new` → This week.
 * - `/briefing/<industry>/<week>` → Explore with that industry and the shortest time filter that reaches back to
 *   the week's Monday ({@link sinceForWeek}).
 * - `/search?q=` → Explore searching the same words over All time, as search covered every paper.
 * - `/learn` → Explore; `/learn/<paper>` → that paper's page, the old-style id's slash sent as "/" or "%2F".
 *
 * Every Explore address keeps a valid `?mix=`. Unknown industries and weeks are left alone, so they still 404.
 */
export function oldPageTarget(pathname: string, params: URLSearchParams, now: Date = new Date()): string | undefined {
  const [first, ...rest] = pathname.split("/").filter(Boolean);
  const mix = parseMix(params.get("mix"));
  const explore = (fields: { industry?: Parameters<typeof exploreHref>[0]["industry"]; since: Since; q?: string }) =>
    exploreHref({ ...fields, mix, limit: PAGE_SIZE });

  if (first === "briefing") {
    const [industry, week, ...extra] = rest;
    if (!industry || !isIndustry(industry) || extra.length > 0) return undefined;
    if (week === undefined) return explore({ industry, since: sinceForTopList(params.get("since")) });
    return isWeek(week) ? explore({ industry, since: sinceForWeek(week, now) }) : undefined;
  }
  if (first === "search" && rest.length === 0) {
    const q = params.get("q")?.trim();
    return explore({ since: "any", q: q || undefined });
  }
  if (first === "learn") {
    return rest.length === 0 ? explore({ since: "month" }) : paperPath(idFromSegments(rest));
  }
  return undefined;
}

/** Explore's time filter for the industry page's `since`: it opened on any time, and "new" meant recent papers. */
export function sinceForTopList(raw: string | null): Since {
  if (raw === "week" || raw === "new") return "week";
  if (raw === "month") return "month";
  return "any";
}

/**
 * Explore's time filter for a weekly briefing: the shortest window that reaches back to the week's Monday, so the
 * week's papers fit. The current week is This week; a week that started in the past 30 days is This month;
 * anything older is All time.
 */
export function sinceForWeek(week: string, now: Date): Since {
  for (const since of ["week", "month"] as const) if (week >= (sinceDate(since, now) ?? "")) return since;
  return "any";
}
