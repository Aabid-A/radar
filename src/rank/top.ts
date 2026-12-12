import { categoriesFor, RANK_CONFIG, type Industry } from "@/config/industries";
import type { Item, RankedItem } from "@/store/types";
import { mixToWeights, presetPoints, sameMix, type Mix } from "./mix";
import { boostRanked, byScore, combinedScore, rankItems, rerank, type Weights } from "./rank";
import { applyView, DEFAULT_VIEW, type View } from "./view";

/** How far back a top list looks. */
export const SINCE = {
  any: { label: "Any time", days: undefined },
  month: { label: "Past month", days: 30 },
  week: { label: "Past week", days: 7 },
} as const;
export type Since = keyof typeof SINCE;

export const parseSince = (s: string | undefined): Since => (s === "month" || s === "week" ? s : "any");

/** The earliest publication date a top list includes (ISO date), or undefined for any time. */
export function sinceDate(since: Since, now: Date = new Date()): string | undefined {
  const days = SINCE[since].days;
  return days === undefined ? undefined : new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * Ids of the papers a personal boost of at most `weight` either way could bring into the lists
 * topList ranks with it: the candidate pool (its top `candidatePoolSize`) and, with limits, the
 * top `size` within them. A paper more than 2 x `weight` below the last place of a list can't
 * reach it, so only these need a boost, which keeps the word-overlap work small (ADR 0006).
 */
export function reachable(
  items: Item[],
  feedback: ReadonlyMap<string, number>,
  view: View = DEFAULT_VIEW,
  weight: number = RANK_CONFIG.personalWeight,
  size: number = RANK_CONFIG.briefingSize,
): Set<string> {
  const out = new Set<string>();
  const add = (list: Item[], k: number) => {
    const ranked = rankItems(list, list.length, feedback);
    const last = ranked[Math.min(k, ranked.length) - 1];
    if (!last) return;
    for (const r of ranked) {
      if (r.combined < last.combined - 2 * weight) break;
      out.add(r.paper.id);
    }
  };
  add(items, Math.max(RANK_CONFIG.candidatePoolSize, size));
  const within = applyView(items, view);
  if (within.length < items.length) add(within, size);
  return out;
}

/** Points across the mix pad whose top papers join the candidates: a GRID x GRID lattice, corners included. */
const GRID = 5;

/**
 * An industry's top list: the best `size` papers by the official weights and reader thumbs,
 * plus candidates for the reader's own mix and limits. A briefing freezes 30 papers; a top
 * list draws on every stored paper, which is too many to send to the browser. So the pool
 * holds the exact top `size` for the reader's current mix and limits (from the link), plus
 * the top `size` at each point of a lattice across the pad, so the list can follow a drag
 * before the server ranks the new point exactly.
 */
export function topList(
  items: Item[],
  defaults: Weights,
  feedback: ReadonlyMap<string, number>,
  reader: { mix?: Mix | null; view?: View; boost?: ReadonlyMap<string, number> } = {},
  size: number = RANK_CONFIG.briefingSize,
): { items: RankedItem[]; candidates: RankedItem[] } {
  const byId = new Map(items.map((i) => [i.paper.id, i]));
  // The official order, or the reader's personal one (ADR 0006) when they have rated papers.
  const boost = reader.boost;
  const rank = (list: Item[], n: number) =>
    boost && boost.size > 0 ? boostRanked(rankItems(list, list.length, feedback), boost, n) : rankItems(list, n, feedback);
  const official = rank(items, size);
  const chosen = new Set(official.map((i) => i.paper.id));
  const extra = new Map<string, Item>();
  const consider = (list: RankedItem[]) => {
    for (const r of list) if (!chosen.has(r.paper.id)) extra.set(r.paper.id, byId.get(r.paper.id)!);
  };
  consider(rank(items, RANK_CONFIG.candidatePoolSize));
  const view = reader.view ?? DEFAULT_VIEW;
  const within = applyView(items, view);
  if (within.length < items.length) consider(rank(within, size));
  const mix = reader.mix;
  if (mix && !sameMix(mix, presetPoints(defaults)[0]!.mix)) consider(rerank(within, mixToWeights(mix, defaults), size));
  for (let gy = 0; gy < GRID; gy++) {
    for (let gx = 0; gx < GRID; gx++) {
      consider(rerank(items, mixToWeights({ x: (gx * 100) / (GRID - 1), y: (gy * 100) / (GRID - 1) }, defaults), size));
    }
  }
  const candidates = rank([...extra.values()], extra.size).map((i) => ({ ...i, rank: i.rank + official.length }));
  return { items: official, candidates };
}

/** The weights a reader's mix stands for: the official ones without a mix. */
export const readerWeights = (mix: Mix | null | undefined, defaults: Weights = RANK_CONFIG.weights): Weights => (mix ? mixToWeights(mix, defaults) : defaults);

/** What a reader's own order is made of: their mix, everyone's thumbs, their personal boost, and what they hid. */
export type ReaderRanking = {
  /** Paper id -> net thumbs from every reader. */
  feedback?: ReadonlyMap<string, number>;
  /** Personal ranking boost (paper id -> points, ADR 0006). */
  boost?: ReadonlyMap<string, number>;
  mix?: Mix | null;
  /** Ids of papers the reader marked Not for me: left out. */
  hidden?: ReadonlySet<string>;
  /** Only papers of this industry. */
  industry?: Industry;
};

/**
 * Every item in the reader's order, best first and numbered from 1: the mix's weights (the official ones
 * without a mix), plus thumbs and personal boost, hidden items and other industries left out. `combined` is
 * that score, so the overall score's dots follow the order. Today and Explore both rank this way.
 */
export function readerRanked(items: readonly Item[], reader: ReaderRanking = {}, defaults: Weights = RANK_CONFIG.weights): RankedItem[] {
  const categories = reader.industry ? new Set(categoriesFor([reader.industry])) : undefined;
  const weights = readerWeights(reader.mix, defaults);
  return items
    .filter((i) => !reader.hidden?.has(i.paper.id) && (!categories || i.paper.categories.some((c) => categories.has(c))))
    .map((i) => ({
      ...i,
      combined:
        combinedScore(i.judged, weights) +
        RANK_CONFIG.feedbackWeight * (reader.feedback?.get(i.paper.id) ?? 0) +
        (reader.boost?.get(i.paper.id) ?? 0),
    }))
    .sort(byScore)
    .map((i, n) => ({ ...i, rank: n + 1 }));
}
