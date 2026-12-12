import type { Judged } from "@/store/types";
import { MIX_AXES } from "./mix";

type StrengthKey = (typeof MIX_AXES)[number]["key"];

/** One point of a paper's radar chart: 1 to 5, where more is always better. */
export type Strength = {
  key: StrengthKey;
  label: string;
  value: number;
  /** The judge's reason for the score this point comes from. */
  reason: string;
  /** The judge's own score, where the point is that score turned around: its reason argues about this one. */
  turnedFrom?: { name: string; value: number };
};

/** A score where less is better, turned around so that more is better: 5 becomes 1. */
const turn = (score: number): number => 6 - score;

/**
 * The four points of a paper's radar chart, in chart order (top, right, bottom, left) and named as on the
 * mix pad. Difficulty and barriers are turned around, so a bigger shape is always a better paper.
 */
export function strengths(j: Judged): Strength[] {
  const of: Record<StrengthKey, Omit<Strength, "key" | "label">> = {
    opportunity: { value: j.opportunity, reason: j.opportunityReason },
    commercial: { value: j.commercial, reason: j.commercialReason },
    ease: { value: turn(j.difficulty), reason: j.difficultyReason, turnedFrom: { name: "difficulty", value: j.difficulty } },
    lowBarriers: { value: turn(j.barriers), reason: j.barriersReason, turnedFrom: { name: "barriers", value: j.barriers } },
  };
  return MIX_AXES.map(({ key, label }) => ({ key, label, ...of[key] }));
}
