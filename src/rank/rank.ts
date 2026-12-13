import { INDUSTRIES, RANK_CONFIG, type Industry } from "@/config/industries";
import type { Item, RankedItem } from "@/store/types";
import { RANK_SCALE, rankScore } from "./scale";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The briefing week a date falls in, named by its Monday (UTC): "2026-12-07". */
export function weekOf(date: Date): string {
  const day = (date.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - day)).toISOString().slice(0, 10);
}

export const isWeek = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && weekOf(new Date(`${s}T00:00:00Z`)) === s;

/** The week before the one `date` falls in: the week that just ended. */
export const previousWeek = (date: Date): string => weekOf(new Date(date.getTime() - 7 * DAY_MS));

export const isIndustry = (s: string): s is Industry => Object.hasOwn(INDUSTRIES, s);

export type Weights = { opportunity: number; commercial: number; difficulty: number; barriers: number };

/**
 * Sum of weight x score, with every score on the 1-10 range (src/rank/scale.ts), so papers judged on 1-5 and on 1-10
 * rank against each other fairly.
 */
export function combinedScore(j: Item["judged"], w: Weights = RANK_CONFIG.weights): number {
  return (
    w.opportunity * rankScore(j, "opportunity") +
    w.commercial * rankScore(j, "commercial") +
    w.difficulty * rankScore(j, "difficulty") +
    w.barriers * rankScore(j, "barriers")
  );
}

const SCORE_MIN = 1;
const SCORE_MAX = RANK_SCALE;

/** Lowest and highest combined score the weights can give, with every axis scored SCORE_MIN to SCORE_MAX. */
function combinedRange(w: Weights): { min: number; max: number } {
  let min = 0;
  let max = 0;
  for (const weight of [w.opportunity, w.commercial, w.difficulty, w.barriers]) {
    min += Math.min(weight * SCORE_MIN, weight * SCORE_MAX);
    max += Math.max(weight * SCORE_MIN, weight * SCORE_MAX);
  }
  return { min, max };
}

/** Nudges a score that sits on a half, give or take floating-point noise, to the same side every time. */
const HALF_NOISE = 1e-6;

/**
 * The overall score, a whole number from 0 to 100: a combined score scaled across the range these weights
 * can give, so it never disagrees with the order. Thumbs and the personal boost can push a combined score
 * past that range, which still gives 0 or 100. Weights that rank nothing apart (all zero) give 0.
 */
export function overallScore(combined: number, w: Weights = RANK_CONFIG.weights): number {
  const { min, max } = combinedRange(w);
  if (max <= min) return 0;
  return Math.min(100, Math.max(0, Math.round((100 * (combined - min)) / (max - min) + HALF_NOISE)));
}

/** The items of one industry published in one week. */
export function itemsFor(items: Item[], industry: Industry, week: string): Item[] {
  const start = Date.parse(`${week}T00:00:00Z`);
  const cats: readonly string[] = INDUSTRIES[industry];
  return items.filter((i) => {
    const t = Date.parse(i.paper.publishedAt);
    return t >= start && t < start + 7 * DAY_MS && i.paper.categories.some((c) => cats.includes(c));
  });
}

/** Order for papers with the same score: more citations, then newer, then id. Negative puts `a` first. */
export function tieOrder(a: Item, b: Item): number {
  return (
    (b.citationCount ?? 0) - (a.citationCount ?? 0) ||
    b.paper.publishedAt.localeCompare(a.paper.publishedAt) ||
    a.paper.id.localeCompare(b.paper.id)
  );
}

/** Scores closer than this are a tie: weights from the mix pad carry floating-point noise. */
const TIE = 1e-9;

/** Negative puts `a` first: the higher score, or on a tie the tie order. */
export function byScore(a: Item & { combined: number }, b: Item & { combined: number }): number {
  return Math.abs(a.combined - b.combined) < TIE ? tieOrder(a, b) : b.combined - a.combined;
}

function sortAndNumber(scored: (Item & { combined: number })[], size: number): RankedItem[] {
  return scored
    .sort(byScore)
    .slice(0, Math.max(0, size))
    .map((i, n) => ({ ...i, rank: n + 1 }));
}

/** Top items by combined score plus `feedbackWeight` per net thumb in `feedback` (paper id -> net thumbs). Ties: more citations, then newer, then id, so the order is stable. */
export function rankItems(
  items: Item[],
  size: number = RANK_CONFIG.briefingSize,
  feedback: ReadonlyMap<string, number> = new Map(),
  feedbackWeight: number = RANK_CONFIG.feedbackWeight,
): RankedItem[] {
  return sortAndNumber(
    items.map((i) => ({ ...i, combined: combinedScore(i.judged) + feedbackWeight * (feedback.get(i.paper.id) ?? 0) })),
    size,
  );
}

/**
 * Re-rank already ranked items with a reader's personal boost (paper id -> points, see
 * similar.ts) added to each combined score. With no boost the order is unchanged.
 */
export function boostRanked(items: RankedItem[], boost: ReadonlyMap<string, number>, size: number = RANK_CONFIG.briefingSize): RankedItem[] {
  return sortAndNumber(
    items.map((i) => ({ ...i, combined: i.combined + (boost.get(i.paper.id) ?? 0) })),
    size,
  );
}

/** A reader's own top `size` from a briefing's frozen items, by their weights. Thumbs don't count here. */
export function rerank(pool: Item[], weights: Weights, size: number = RANK_CONFIG.briefingSize): RankedItem[] {
  return sortAndNumber(
    pool.map((i) => ({ ...i, combined: combinedScore(i.judged, weights) })),
    size,
  );
}
