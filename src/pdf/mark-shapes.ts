import { getStroke, type StrokeOptions } from "perfect-freehand";
import type { MarkColour, PageRect, StrokeKind, StrokePoint } from "./marks";

/**
 * How marks look, shared by the reader (SVG over the page) and the export (drawn into the PDF), so an exported mark
 * looks the same as on screen.
 */

/** Colours as `#rrggbb`: the same values as the `--mark-<colour>` tokens in tokens.css (a test keeps them equal). */
export const MARK_HEX: Record<MarkColour, string> = {
  ink: "#1c1c22",
  red: "#d32f2f",
  blue: "#1e5fc4",
  yellow: "#ffd84a",
  green: "#6fdc86",
  pink: "#ff8cc6",
};

/** A note's marker: the amber of the `--note-marker` token. */
export const NOTE_HEX = "#f0b44c";

/** How see-through highlights are, laid over the page with multiply so the words stay readable (`--highlight-opacity`). */
export const HIGHLIGHT_OPACITY = 0.45;

/** A text highlight's corners, in page units: soft, as a marker's edge, and small enough to keep to the words. */
export const HIGHLIGHT_CORNER = 1.5;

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

/** The SVG path of a rectangle with corners rounded by `HIGHLIGHT_CORNER` (less on a tiny rectangle), as <rect rx> draws it. */
export function roundedRectPath([x, y, w, h]: PageRect): string {
  const r = Math.min(HIGHLIGHT_CORNER, w / 2, h / 2);
  const f = (n: number) => Math.round(n * 1000) / 1000;
  return [
    `M${f(x + r)},${f(y)}`,
    `H${f(x + w - r)}`,
    `Q${f(x + w)},${f(y)} ${f(x + w)},${f(y + r)}`,
    `V${f(y + h - r)}`,
    `Q${f(x + w)},${f(y + h)} ${f(x + w - r)},${f(y + h)}`,
    `H${f(x + r)}`,
    `Q${f(x)},${f(y + h)} ${f(x)},${f(y + h - r)}`,
    `V${f(y + r)}`,
    `Q${f(x)},${f(y)} ${f(x + r)},${f(y)}`,
    "Z",
  ].join("");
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
