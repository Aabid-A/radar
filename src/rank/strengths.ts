import type { Judged, ScoreScale } from "@/store/types";
import { MIX_AXES } from "./mix";

type StrengthKey = (typeof MIX_AXES)[number]["key"];

/** One point of a paper's radar chart: 1 to `max` (the paper's scale), where more is always better. */
export type Strength = {
  key: StrengthKey;
  label: string;
  value: number;
  /** The scale the paper was judged on: a value is "of 5" or "of 10", and the chart draws it as a share of this. */
  max: ScoreScale;
  /** The judge's reason for the score this point comes from. */
  reason: string;
  /** The judge's own score, where the point is that score turned around: its reason argues about this one. */
  turnedFrom?: { name: string; value: number };
};

/** A score where less is better, turned around so that more is better: the top of the scale becomes 1 (11 minus the score on 1-10). */
const turn = (score: number, scale: ScoreScale): number => scale + 1 - score;

/**
 * The four points of a paper's radar chart, in chart order (top, right, bottom, left) and named as on the
 * mix pad. Difficulty and barriers are turned around, so a bigger shape is always a better paper.
 */
export function strengths(j: Judged): Strength[] {
  const of: Record<StrengthKey, Omit<Strength, "key" | "label" | "max">> = {
    opportunity: { value: j.opportunity, reason: j.opportunityReason },
    commercial: { value: j.commercial, reason: j.commercialReason },
    ease: { value: turn(j.difficulty, j.scale), reason: j.difficultyReason, turnedFrom: { name: "difficulty", value: j.difficulty } },
    lowBarriers: { value: turn(j.barriers, j.scale), reason: j.barriersReason, turnedFrom: { name: "barriers", value: j.barriers } },
  };
  return MIX_AXES.map(({ key, label }) => ({ key, label, max: j.scale, ...of[key] }));
}
