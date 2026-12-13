import { getStroke, type StrokeOptions } from "perfect-freehand";
import type { StrokeKind, StrokePoint } from "@/pdf/marks";

/**
 * How each kind of stroke is drawn. The pen thins and thickens with the Pencil's pressure; the highlighter keeps one
 * width, like a marker, and is drawn see-through (globals.css).
 */
const OPTIONS: Record<StrokeKind, StrokeOptions> = {
  pen: { thinning: 0.6, smoothing: 0.5, streamline: 0.4, simulatePressure: false },
  highlighter: { thinning: 0, smoothing: 0.5, streamline: 0.5, simulatePressure: false, start: { cap: false }, end: { cap: false } },
};

/** The SVG path of a stroke's outline, in page coordinates. `done` is false while the stroke is still being drawn. */
export function strokeOutline(kind: StrokeKind, size: number, points: readonly StrokePoint[], done = true): string {
  const outline = getStroke(points as StrokePoint[], { ...OPTIONS[kind], size, last: done });
  return pathFromOutline(outline);
}

/** A closed path through the outline's points, smoothed with quadratic curves through the midpoints. */
function pathFromOutline(outline: number[][]): string {
  if (outline.length < 2) return "";
  const f = (n: number) => Math.round(n * 100) / 100;
  const [first, ...rest] = outline as [number, number][];
  let d = `M${f(first![0])},${f(first![1])}Q`;
  const all = [first!, ...rest, first!];
  for (let i = 0; i < all.length - 1; i++) {
    const [x0, y0] = all[i]!;
    const [x1, y1] = all[i + 1]!;
    d += `${f(x0)},${f(y0)} ${f((x0 + x1) / 2)},${f((y0 + y1) / 2)} `;
  }
  return `${d.trimEnd()}Z`;
}
