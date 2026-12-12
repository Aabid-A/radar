import type { Judged } from "@/store/types";

/** The judge's four scores, in the order they show, with their names. */
export const AXES = [
  ["opportunity", "Opportunity"],
  ["commercial", "Commercial"],
  ["difficulty", "Difficulty"],
  ["barriers", "Barriers"],
] as const;

export type Axis = (typeof AXES)[number][0];

/** A score as five dots, filled up to the score, with the number for screen readers. */
export function ScoreDots({ judged, axis }: { judged: Judged; axis: Axis }) {
  return (
    <>
      <span className="dots" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} className="dot" data-filled={n <= judged[axis]} />
        ))}
      </span>
      <span className="visually-hidden">{judged[axis]} of 5</span>
    </>
  );
}
