import { RANK_CONFIG } from "@/config/industries";
import type { Judged } from "@/judge/judge";
import { presetPoints, type Mix } from "@/rank/mix";
import { combinedScore } from "@/rank/rank";
import { readerRanked } from "@/rank/top";
import type { Item } from "@/store/types";
import { pearson, spearman } from "../metrics";
import { AXES } from "./finer-judge";

/** One paper judged both ways, next to the owner's opportunity rating (1-5). */
export type Comparison = { id: string; title: string; owner: number; current: Judged; finer: Judged };

/** A stored item with its current scores, next to its trial scores. */
export type ScaleComparison = { item: Item; finer: Judged };

/** What the two scales are measured on when there is no owner's rating. */
export type ScaleMeasures = {
  /** Pearson correlation between opportunity and commercial; null when either score is the same for every paper. */
  correlation: number | null;
  /** Papers that share all four scores with at least one other paper. */
  sameScores: number;
  /** Papers that share their combined score, under the official weights, with at least one other paper. */
  sameCombined: number;
};

export type Measures = ScaleMeasures & {
  /** Spearman correlation between the judge's opportunity scores and the owner's, as in the eval gate. */
  ownerMatch: number;
};

/** How many values appear more than once, counting every copy. */
function tied(values: (string | number)[]): number {
  const counts = new Map<string | number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return values.filter((v) => counts.get(v)! > 1).length;
}

export function scaleMeasures(judged: Judged[]): ScaleMeasures {
  const opportunity = judged.map((j) => j.opportunity);
  const commercial = judged.map((j) => j.commercial);
  const constant = [opportunity, commercial].some((scores) => new Set(scores).size < 2);
  return {
    correlation: constant ? null : pearson(opportunity, commercial),
    sameScores: tied(judged.map((j) => AXES.map((axis) => j[axis]).join(","))),
    sameCombined: tied(judged.map((j) => combinedScore(j))),
  };
}

export function measure(papers: Comparison[], scale: "current" | "finer"): Measures {
  return {
    ...scaleMeasures(papers.map((p) => p[scale])),
    ownerMatch: spearman(new Map(papers.map((p) => [p.id, p[scale].opportunity])), new Map(papers.map((p) => [p.id, p.owner]))),
  };
}

/** The issue's guide for switching: below this, opportunity and commercial say different things. */
export const CORRELATION_GUIDE = 0.7;

/** Which of the issue's three guides for switching the finer scores meet. */
export function checkGuides(current: Measures, finer: Measures): { correlation: boolean; ties: boolean; ownerMatch: boolean } {
  return {
    correlation: finer.correlation !== null && finer.correlation < CORRELATION_GUIDE,
    // both counts must fall to half or less
    ties: finer.sameScores <= current.sameScores / 2 && finer.sameCombined <= current.sameCombined / 2,
    ownerMatch: finer.ownerMatch >= current.ownerMatch,
  };
}

/** The points compared with Official: every other preset, then the pad's four corners. */
export const TUNE_POINTS: readonly { name: string; mix: Mix }[] = [
  ...presetPoints(RANK_CONFIG.weights).filter((p) => p.id !== "official"),
  { name: "Opportunity corner", mix: { x: 0, y: 0 } },
  { name: "Commercial corner", mix: { x: 100, y: 0 } },
  { name: "Easy to build corner", mix: { x: 0, y: 100 } },
  { name: "Low barriers corner", mix: { x: 100, y: 100 } },
];

const TOP = RANK_CONFIG.briefingSize;

/**
 * For each point in TUNE_POINTS, how many of its top 10 are also in Official's top 10, ranked the way
 * Explore ranks with no thumbs, personal boost or hidden papers. The pad's weights are the same on both
 * scales, so a 1-10 score counts twice as much as a 1-5 one; that changes no order within one scale,
 * and only orders within one scale are compared here.
 */
export function sharedWithOfficial(items: readonly Item[]): number[] {
  const top = (mix?: Mix) => readerRanked(items, { mix }).slice(0, TOP).map((i) => i.paper.id);
  const official = new Set(top());
  return TUNE_POINTS.map((p) => top(p.mix).filter((id) => official.has(id)).length);
}
