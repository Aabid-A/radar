/**
 * The mix map: which paper ranks first at each point of the mix pad. The pad is split into
 * territories, one per paper that leads somewhere, with smooth borders where two papers tie.
 * Pure functions over pad units (0 to 100), so the component only draws.
 */
import type { Item } from "@/store/types";
import type { Mix } from "./mix";
import { combinedScore, byScore, type Weights } from "./rank";

/** One horizontal run of fill cells that share a leader. */
export type Run = { id: string; x: number; y: number; w: number; h: number };
export type Territory = { id: string; title: string; share: number; tone: number; x: number; y: number };
/** `tones` gives every territory, named or not, its shade (0 to TONES - 1). */
export type MixMap = { runs: Run[]; borders: string; territories: Territory[]; tones: Record<string, number> };

/** A mix is whole numbers from 0 to 100, so the fill has one cell per reachable point. */
const POINTS = 101;
/** Borders are traced on a coarser grid, then refined by bisection. */
const TRACE = 50;
/** Interior trace lines sit a little off the whole numbers, where ties along a straight line would hide a border. */
const TRACE_OFFSET = 0.37;
/** Territories smaller than this share of the pad get no name on the map. */
const LABEL_SHARE = 0.03;
/** How many shades the territories alternate between, so neighbours differ. */
export const TONES = 4;

type Pool = readonly Item[];

/** The item that ranks first for these weights. */
export function leaderFor(pool: Pool, w: Weights): Item {
  let best = { ...pool[0]!, combined: combinedScore(pool[0]!.judged, w) };
  for (let i = 1; i < pool.length; i++) {
    const it = { ...pool[i]!, combined: combinedScore(pool[i]!.judged, w) };
    if (byScore(it, best) < 0) best = it;
  }
  return pool.find((p) => p.paper.id === best.paper.id)!;
}

/**
 * `weightsAt` must be the function the list is ranked with, so the territory under any
 * reachable point is the list's first paper there.
 */
export function buildMixMap(pool: Pool, weightsAt: (mix: Mix) => Weights): MixMap {
  if (pool.length === 0) return { runs: [], borders: "", territories: [], tones: {} };

  // Fill: the leader at each reachable point, drawn as the cell around it (half cells on the edges).
  const grid: string[][] = [];
  for (let y = 0; y < POINTS; y++) {
    const row: string[] = [];
    for (let x = 0; x < POINTS; x++) row.push(leaderFor(pool, weightsAt({ x, y })).paper.id);
    grid.push(row);
  }
  const lo = (k: number) => Math.max(0, k - 0.5);
  const size = (k: number) => Math.min(100, k + 0.5) - lo(k);
  const runs: Run[] = [];
  const area = new Map<string, number>();
  const sum = new Map<string, [number, number]>();
  const near = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (a === b) return;
    if (!near.has(a)) near.set(a, new Set());
    if (!near.has(b)) near.set(b, new Set());
    near.get(a)!.add(b);
    near.get(b)!.add(a);
  };
  for (let y = 0; y < POINTS; y++) {
    let start = 0;
    for (let x = 0; x < POINTS; x++) {
      const id = grid[y]![x]!;
      const a = size(x) * size(y);
      area.set(id, (area.get(id) ?? 0) + a);
      const s = sum.get(id) ?? [0, 0];
      sum.set(id, [s[0] + x * a, s[1] + y * a]);
      if (x + 1 < POINTS) link(id, grid[y]![x + 1]!);
      if (y + 1 < POINTS) link(id, grid[y + 1]![x]!);
      if (x + 1 === POINTS || grid[y]![x + 1] !== id) {
        runs.push({ id, x: lo(start), y: lo(y), w: lo(x) + size(x) - lo(start), h: size(y) });
        start = x + 1;
      }
    }
  }

  // Shades: largest territories first, each takes the first shade no neighbour has.
  const tone = new Map<string, number>();
  for (const id of [...area.keys()].sort((a, b) => area.get(b)! - area.get(a)!)) {
    const used = new Set([...(near.get(id) ?? [])].map((n) => tone.get(n)));
    let t = 0;
    while (t < TONES - 1 && used.has(t)) t++;
    tone.set(id, t);
  }

  const byId = new Map(pool.map((it) => [it.paper.id, it]));
  const territories: Territory[] = [...area.entries()]
    .filter(([, a]) => a / (100 * 100) >= LABEL_SHARE)
    .map(([id, a]) => {
      const [sx, sy] = sum.get(id)!;
      // A curved territory's centre can fall outside it: then use its own point nearest the centre.
      const cx = sx / a;
      const cy = sy / a;
      let px = Math.round(cx);
      let py = Math.round(cy);
      if (grid[py]?.[px] !== id) {
        let best = Infinity;
        for (let y = 0; y < POINTS; y++)
          for (let x = 0; x < POINTS; x++)
            if (grid[y]![x] === id) {
              const d = (x - cx) ** 2 + (y - cy) ** 2;
              if (d < best) [best, px, py] = [d, x, y];
            }
      }
      return { id, title: byId.get(id)!.paper.title, share: a / (100 * 100), tone: tone.get(id)!, x: px, y: py };
    })
    .sort((a, b) => b.share - a.share);

  return { runs, borders: traceBorders(pool, weightsAt), territories, tones: Object.fromEntries(tone) };
}

/**
 * Borders between territories as one SVG path. On each cell edge whose ends have different
 * leaders, the tie point is found by bisection; a cell with two such points gets a segment,
 * one with more (where three territories meet) joins them at their middle.
 */
function traceBorders(pool: Pool, weightsAt: (mix: Mix) => Weights): string {
  const at = (k: number) => (k === 0 || k === TRACE ? (k * 100) / TRACE : (k * 100) / TRACE + TRACE_OFFSET);
  const lead: Item[][] = [];
  for (let j = 0; j <= TRACE; j++) {
    const row: Item[] = [];
    for (let i = 0; i <= TRACE; i++) row.push(leaderFor(pool, weightsAt({ x: at(i), y: at(j) })));
    lead.push(row);
  }
  const tie = (ax: number, ay: number, bx: number, by: number, a: Item, b: Item): [number, number] => {
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 14; k++) {
      const t = (lo + hi) / 2;
      const w = weightsAt({ x: ax + (bx - ax) * t, y: ay + (by - ay) * t });
      if (combinedScore(a.judged, w) >= combinedScore(b.judged, w)) lo = t;
      else hi = t;
    }
    const t = (lo + hi) / 2;
    return [ax + (bx - ax) * t, ay + (by - ay) * t];
  };
  const round = (n: number) => Number(n.toFixed(2));
  const parts: string[] = [];
  for (let j = 0; j < TRACE; j++) {
    for (let i = 0; i < TRACE; i++) {
      const [x0, y0, x1, y1] = [at(i), at(j), at(i + 1), at(j + 1)];
      const leaders = [lead[j]![i]!, lead[j]![i + 1]!, lead[j + 1]![i + 1]!, lead[j + 1]![i]!];
      const corners: [number, number][] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      const hits: [number, number][] = [];
      for (let e = 0; e < 4; e++) {
        const a = leaders[e]!;
        const b = leaders[(e + 1) % 4]!;
        if (a !== b) hits.push(tie(...corners[e]!, ...corners[(e + 1) % 4]!, a, b));
      }
      if (hits.length === 2) parts.push(`M${round(hits[0]![0])} ${round(hits[0]![1])}L${round(hits[1]![0])} ${round(hits[1]![1])}`);
      else if (hits.length > 2) {
        const mx = hits.reduce((s, h) => s + h[0], 0) / hits.length;
        const my = hits.reduce((s, h) => s + h[1], 0) / hits.length;
        for (const h of hits) parts.push(`M${round(h[0])} ${round(h[1])}L${round(mx)} ${round(my)}`);
      }
    }
  }
  return parts.join("");
}
