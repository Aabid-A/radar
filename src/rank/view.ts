/**
 * A reader's view over a briefing: sort order and filters. Pure functions; the
 * published briefing is never changed, only reordered or hidden on screen.
 */
import type { Judged, RankedItem } from "@/store/types";

export const SORTS = ["rank", "opportunity", "commercial", "difficulty", "barriers"] as const;
export type Sort = (typeof SORTS)[number];

/** Highest value of a score; a limit of MAX_LEVEL hides nothing. */
export const MAX_LEVEL = 5;

export type View = { sort: Sort; maxDifficulty: number; maxBarriers: number };

export const DEFAULT_VIEW: View = { sort: "rank", maxDifficulty: MAX_LEVEL, maxBarriers: MAX_LEVEL };

const isSort = (s: unknown): s is Sort => typeof s === "string" && (SORTS as readonly string[]).includes(s);

function level(v: unknown): number {
  const n = typeof v === "string" ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= MAX_LEVEL ? n : MAX_LEVEL;
}

/** Reads a view from query-string style values; anything missing or invalid falls back to the default. */
export function parseView(params: { get(name: string): string | null }): View {
  const sort = params.get("sort");
  return {
    sort: isSort(sort) ? sort : DEFAULT_VIEW.sort,
    maxDifficulty: level(params.get("maxDifficulty")),
    maxBarriers: level(params.get("maxBarriers")),
  };
}

/** Query string for a view, leaving out values that equal the default ("" for the default view). */
export function viewToQuery(view: View): string {
  const p = new URLSearchParams();
  if (view.sort !== DEFAULT_VIEW.sort) p.set("sort", view.sort);
  if (view.maxDifficulty !== MAX_LEVEL) p.set("maxDifficulty", String(view.maxDifficulty));
  if (view.maxBarriers !== MAX_LEVEL) p.set("maxBarriers", String(view.maxBarriers));
  return p.toString();
}

export const hasQuery = (params: URLSearchParams): boolean => ["sort", "maxDifficulty", "maxBarriers"].some((k) => params.has(k));

/** The stored form of a view; parse it back with `parseStoredView`. */
export const serializeView = (view: View): string => JSON.stringify(view);

/** Reads a stored view; corrupt or foreign data gives the default view. */
export function parseStoredView(raw: string | null): View {
  if (!raw) return DEFAULT_VIEW;
  try {
    const o: unknown = JSON.parse(raw);
    if (typeof o !== "object" || o === null) return DEFAULT_VIEW;
    const r = o as Record<string, unknown>;
    return parseView({ get: (k) => (r[k] === undefined || r[k] === null ? null : String(r[k])) });
  } catch {
    return DEFAULT_VIEW;
  }
}

/** Sort keys: rank is best first (1 is top); opportunity and commercial are highest first; difficulty and barriers are lowest first (easiest build first). */
const KEY: Record<Exclude<Sort, "rank">, { score: keyof Pick<Judged, "opportunity" | "commercial" | "difficulty" | "barriers">; dir: 1 | -1 }> = {
  opportunity: { score: "opportunity", dir: -1 },
  commercial: { score: "commercial", dir: -1 },
  difficulty: { score: "difficulty", dir: 1 },
  barriers: { score: "barriers", dir: 1 },
};

/** Items after hiding those above the difficulty and barriers limits, in the chosen order. Ties keep briefing rank. Returns a new array. */
export function applyView<T extends Pick<RankedItem, "rank" | "judged">>(items: readonly T[], view: View): T[] {
  const shown = items.filter((i) => i.judged.difficulty <= view.maxDifficulty && i.judged.barriers <= view.maxBarriers);
  if (view.sort === "rank") return shown.sort((a, b) => a.rank - b.rank);
  const { score, dir } = KEY[view.sort];
  return shown.sort((a, b) => dir * (a.judged[score] - b.judged[score]) || a.rank - b.rank);
}
