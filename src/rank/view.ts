/**
 * A reader's limits over a briefing: hide papers above a difficulty or barriers level.
 * Pure functions; the published briefing is never changed, only hidden on screen. The
 * order comes from the reader's mix (see mix.ts).
 */
import type { RankedItem } from "@/store/types";
import { onRankScale, rankScore } from "./scale";

/**
 * Highest limit level; a limit of MAX_LEVEL hides nothing. Limits are levels from 1 to 5, as saved views and links
 * carry them; a paper's score is compared on the same 1-10 range whatever scale it has (src/rank/scale.ts).
 */
export const MAX_LEVEL = 5;

export type View = { maxDifficulty: number; maxBarriers: number };

export const DEFAULT_VIEW: View = { maxDifficulty: MAX_LEVEL, maxBarriers: MAX_LEVEL };

export const VIEW_KEY = "radar:briefing-view";

function level(v: unknown): number {
  const n = typeof v === "string" ? Number(v) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= MAX_LEVEL ? n : MAX_LEVEL;
}

/** Reads limits from query-string style values; anything missing or invalid means no limit. */
export function parseView(params: { get(name: string): string | null }): View {
  return { maxDifficulty: level(params.get("maxDifficulty")), maxBarriers: level(params.get("maxBarriers")) };
}

/** Query-string pairs for a view, leaving out limits that hide nothing. */
export function viewParams(view: View): [string, string][] {
  const out: [string, string][] = [];
  if (view.maxDifficulty !== MAX_LEVEL) out.push(["maxDifficulty", String(view.maxDifficulty)]);
  if (view.maxBarriers !== MAX_LEVEL) out.push(["maxBarriers", String(view.maxBarriers)]);
  return out;
}

export const VIEW_PARAMS = ["maxDifficulty", "maxBarriers"] as const;

/** The stored form of a view; parse it back with `parseStoredView`. */
export const serializeView = (view: View): string => JSON.stringify(view);

/** Reads a stored view; corrupt or foreign data (including an old view with a sort) keeps only valid limits. */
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

/** Items within the difficulty and barriers limits, in the order given. Returns a new array. */
export function applyView<T extends Pick<RankedItem, "judged">>(items: readonly T[], view: View): T[] {
  const within = (score: number, level: number) => level >= MAX_LEVEL || score <= onRankScale(level, MAX_LEVEL) + 1e-9;
  return items.filter((i) => within(rankScore(i.judged, "difficulty"), view.maxDifficulty) && within(rankScore(i.judged, "barriers"), view.maxBarriers));
}
