import { onRankScale, RANK_SCALE } from "@/rank/scale";
import type { Strength } from "@/rank/strengths";

type Point = readonly [x: number, y: number];

/** The chart's rings: the edge is the top of any scale, and the four inside it are fifths of the way out. */
const RINGS = 5;

/**
 * How many rings out a point sits: its score moved onto 1-10 the way ranking moves it (ADR 0013), so two papers
 * drawn the same also rank the same. A 4 of 5 sits at 7.75 of 10; the top of either scale is the edge.
 */
const reach = (s: Strength): number => (onRankScale(s.value, s.max) / RANK_SCALE) * RINGS;

/** The chart's corners for four values in chart order (top, right, bottom, left), `step` units from the centre per point. */
export function corners([cx, cy]: Point, step: number, [top, right, bottom, left]: readonly number[]): Point[] {
  return [
    [cx, cy - step * top!],
    [cx + step * right!, cy],
    [cx, cy + step * bottom!],
    [cx - step * left!, cy],
  ];
}

const path = (points: readonly Point[]): string => points.map((p) => p.map((n) => Math.round(n * 100) / 100).join(",")).join(" ");
const ring = (centre: Point, step: number, n: number): string => path(corners(centre, step, [n, n, n, n]));

/** The four values in words: "Opportunity 8, Commercial 9, Easy to build 6, Low barriers 3, each out of 10". A paper's four share one scale. */
export const chartText = (strengths: readonly Strength[]): string =>
  `${strengths.map((s) => `${s.label} ${s.value}`).join(", ")}, each out of ${strengths[0]?.max ?? RINGS}`;

const MARK = { centre: [40, 40], step: 7.2 } as const;

/** The small chart in a row: the shape only. Its button says the values. */
export function RadarMark({ strengths }: { strengths: readonly Strength[] }) {
  const { centre, step } = MARK;
  return (
    <svg className="radar-mark" viewBox="0 0 80 80" aria-hidden="true">
      <polygon className="radar-edge" points={ring(centre, step, RINGS)} />
      <polygon className="radar-grid" points={ring(centre, step, RINGS / 2)} />
      <path className="radar-grid" d="M40 4V76M4 40H76" />
      <polygon className="radar-shape" points={path(corners(centre, step, strengths.map(reach)))} />
    </svg>
  );
}

const CHART = { centre: [200, 160], step: 20 } as const;

/** Where each point's name sits, in chart order; its value goes one line below. */
const LABELS = [
  { x: 200, y: 22, anchor: "middle" },
  { x: 312, y: 154, anchor: "start" },
  { x: 200, y: 286, anchor: "middle" },
  { x: 88, y: 154, anchor: "end" },
] as const;

/** The large chart: the shape with each point's name and value. */
export function RadarChart({ strengths }: { strengths: readonly Strength[] }) {
  const { centre, step } = CHART;
  const points = corners(centre, step, strengths.map(reach));
  return (
    <svg className="radar-chart" viewBox="-16 0 432 320" role="img" aria-label={chartText(strengths)}>
      {[1, 2, 3, 4].map((n) => (
        <polygon key={n} className="radar-grid" points={ring(centre, step, n)} />
      ))}
      <polygon className="radar-edge" points={ring(centre, step, RINGS)} />
      <path className="radar-grid" d="M200 60V260M100 160H300" />
      <polygon className="radar-shape" points={path(points)} />
      {points.map(([x, y], n) => (
        <circle key={strengths[n]!.key} className="radar-point" cx={x} cy={y} r="4.5" />
      ))}
      {strengths.map((s, n) => {
        const { x, y, anchor } = LABELS[n]!;
        return (
          <text key={s.key} x={x} y={y} textAnchor={anchor}>
            {s.label}
            <tspan className="radar-value" x={x} dy="1.3em">
              {s.value} of {s.max}
            </tspan>
          </text>
        );
      })}
    </svg>
  );
}

/**
 * The judge's four reasons, beside the large chart. A point that was turned around also gives the judge's own
 * score, because the reason argues about that one: "Easy to build 8 of 10 (difficulty 3 of 10)".
 */
export function StrengthReasons({ strengths }: { strengths: readonly Strength[] }) {
  return (
    <dl className="radar-reasons">
      {strengths.map((s) => (
        <div key={s.key}>
          <dt>
            {s.label}{" "}
            <span>
              {s.value} of {s.max}
              {s.turnedFrom && ` (${s.turnedFrom.name} ${s.turnedFrom.value} of ${s.max})`}
            </span>
          </dt>
          <dd>{s.reason}</dd>
        </div>
      ))}
    </dl>
  );
}
