import type { Judged } from "@/judge/judge";
import { combinedScore } from "@/rank/rank";
import { pearson, spearman } from "../metrics";
import { AXES } from "./finer-judge";

/** One paper judged both ways, next to the owner's opportunity rating (1-5). */
export type Comparison = { id: string; title: string; owner: number; current: Judged; finer: Judged };

export type Measures = {
  /** Pearson correlation between opportunity and commercial; null when either score is the same for every paper. */
  correlation: number | null;
  /** Papers that share all four scores with at least one other paper. */
  sameScores: number;
  /** Papers that share their combined score, under the official weights, with at least one other paper. */
  sameCombined: number;
  /** Spearman correlation between the judge's opportunity scores and the owner's, as in the eval gate. */
  ownerMatch: number;
};

/** How many values appear more than once, counting every copy. */
function tied(values: (string | number)[]): number {
  const counts = new Map<string | number, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return values.filter((v) => counts.get(v)! > 1).length;
}

export function measure(papers: Comparison[], scale: "current" | "finer"): Measures {
  const judged = papers.map((p) => p[scale]);
  const opportunity = judged.map((j) => j.opportunity);
  const commercial = judged.map((j) => j.commercial);
  const constant = [opportunity, commercial].some((scores) => new Set(scores).size < 2);
  return {
    correlation: constant ? null : pearson(opportunity, commercial),
    sameScores: tied(judged.map((j) => AXES.map((axis) => j[axis]).join(","))),
    sameCombined: tied(judged.map((j) => combinedScore(j))),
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
