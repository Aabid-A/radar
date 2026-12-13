import type { PageRect } from "@/pdf/marks";

/** How far an open highlight's outline sits outside its lines, in page units, so it edges the words without crossing them. */
const OUTLINE_PAD = 1;
/**
 * Two lines one above the other join in one outline when the gap between them is at most this many lines' height: a
 * paragraph's break joins, a highlight that jumps far down the page doesn't.
 */
const OUTLINE_JOIN_GAP = 3;

/**
 * One outline round a whole text highlight (an SVG path in page coordinates), shown while its menu is open: the
 * lines' rectangles, a little larger, joined where one line sits over the next, traced as one shape. Lines far apart
 * (two columns) get an outline each.
 */
export function highlightOutline(rects: readonly PageRect[]): string {
  if (rects.length === 0) return "";
  const boxes = rects.map(([x, y, w, h]): PageRect => [x - OUTLINE_PAD, y - OUTLINE_PAD, w + 2 * OUTLINE_PAD, h + 2 * OUTLINE_PAD]);
  // the gap between a line and the nearest line below that shares some of its width, filled where they share it
  const bridges: PageRect[] = [];
  for (const a of boxes) {
    let best: { gap: number; rect: PageRect } | undefined;
    for (const b of boxes) {
      const gap = b[1] - (a[1] + a[3]);
      const left = Math.max(a[0], b[0]);
      const right = Math.min(a[0] + a[2], b[0] + b[2]);
      if (gap <= 0 || right <= left || gap > OUTLINE_JOIN_GAP * Math.max(a[3], b[3])) continue;
      if (!best || gap < best.gap) best = { gap, rect: [left, a[1] + a[3], right - left, gap] };
    }
    if (best) bridges.push(best.rect);
  }
  return traceUnion([...boxes, ...bridges]);
}

/** The outline of the union of rectangles: one closed path per separate piece, corners only where it turns. */
function traceUnion(rects: readonly PageRect[]): string {
  const xs = [...new Set(rects.flatMap(([x, , w]) => [x, x + w]))].sort((a, b) => a - b);
  const ys = [...new Set(rects.flatMap(([, y, , h]) => [y, y + h]))].sort((a, b) => a - b);
  // which cells of the grid the edges make lie inside a rectangle
  const inside = (i: number, j: number): boolean => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1) return false;
    const cx = (xs[i]! + xs[i + 1]!) / 2;
    const cy = (ys[j]! + ys[j + 1]!) / 2;
    return rects.some(([x, y, w, h]) => cx > x && cx < x + w && cy > y && cy < y + h);
  };
  // the cells' sides on the edge of the shape, as grid points, each going clockwise round the inside (y down)
  type P = [number, number];
  const from = new Map<string, P[]>();
  const key = ([i, j]: P) => `${i},${j}`;
  const edge = (a: P, b: P) => from.set(key(a), [...(from.get(key(a)) ?? []), b]);
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < ys.length - 1; j++) {
      if (!inside(i, j)) continue;
      if (!inside(i, j - 1)) edge([i, j], [i + 1, j]);
      if (!inside(i + 1, j)) edge([i + 1, j], [i + 1, j + 1]);
      if (!inside(i, j + 1)) edge([i + 1, j + 1], [i, j + 1]);
      if (!inside(i - 1, j)) edge([i, j + 1], [i, j]);
    }
  }
  const f = (n: number) => Math.round(n * 100) / 100;
  const paths: string[] = [];
  for (const [start] of from) {
    const loop: P[] = [];
    let at = start;
    for (let next = from.get(at)?.pop(); next; next = from.get(at)?.pop()) {
      loop.push(next);
      at = key(next);
    }
    if (loop.length < 4) continue;
    // corners only: a point in the middle of a straight run is left out
    const corners = loop.filter((p, n) => {
      const prev = loop[(n - 1 + loop.length) % loop.length]!;
      const next = loop[(n + 1) % loop.length]!;
      return (prev[0] - p[0]) * (next[1] - p[1]) !== (prev[1] - p[1]) * (next[0] - p[0]);
    });
    paths.push(`M${corners.map(([i, j]) => `${f(xs[i]!)},${f(ys[j]!)}`).join("L")}Z`);
  }
  return paths.join("");
}
