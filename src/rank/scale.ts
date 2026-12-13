/**
 * Scores on two scales (ADR 0013). The judge scores 1-10; papers judged before it keep their 1-5 scores until they
 * are judged again. Ranking never compares the two as they are: it puts every score on the 1-10 range first, so a
 * 4 of 5 counts as 7.75 of 10, not as 4 of 10. What a reader sees keeps the judge's own number and scale.
 */
import type { Judged, ScoreScale } from "@/store/types";

/** The range ranking works in: the judge's scale. */
export const RANK_SCALE = 10 satisfies ScoreScale;

/** A score from 1 to `scale` moved onto 1 to RANK_SCALE, keeping 1 as 1 and the top as the top. */
export const onRankScale = (score: number, scale: ScoreScale): number => 1 + ((score - 1) * (RANK_SCALE - 1)) / (scale - 1);

type Axis = "opportunity" | "commercial" | "difficulty" | "barriers";

/** One of a paper's scores on the 1-10 range, whatever scale it was judged on. */
export const rankScore = (j: Pick<Judged, Axis | "scale">, axis: Axis): number => onRankScale(j[axis], j.scale);
