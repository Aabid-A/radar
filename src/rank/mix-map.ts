/**
 * The mix map: which paper ranks first at each point of the mix pad. The pad is split into
 * territories, one per paper that leads somewhere, with smooth borders where two papers tie.
 * Pure functions over pad units (0 to 100), so the component only draws.
 */
import type { Item } from "@/store/types";
import type { Mix } from "./mix";
import { combinedScore, type Weights } from "./rank";

/** One horizontal run of fill cells that share a leader. */
export type Run = { id: string; x: number; y: number; w: number; h: number };
export type Territory = { id: string; title: string; share: number; tone: number; x: number; y: number };
/** `tones` gives every territory, named or not, its shade (0 to TONES - 1). */
export type MixMap = { runs: Run[]; borders: string; territories: Territory[]; tones: Record<string, number> };

/** Fill cells across the pad; borders are traced on a coarser grid and then refined. */
const FILL = 100;
const TRACE = 50;
/** Territories smaller than this share of the pad get no name on the map. */
const LABEL_SHARE = 0.03;
/** How many shades the territories alternate between, so neighbours differ. */
export const TONES = 4;

type Pool = readonly Item[];

/** The same order rerank uses for a tie: more citations, then newer, then id. */
function before(a: Item, b: Item): boolean {
  return (
    (b.citationCount ?? 0) < (a.citationCount ?? 0) ||
    ((b.citationCount ?? 0) === (a.citationCount ?? 0) &&
      (b.paper.publishedAt < a.paper.publishedAt ||
        (b.paper.publishedAt === a.paper.publishedAt && a.paper.id < b.paper.id)))
  );
}

/** The item that ranks first for these weights. */
export function leaderFor(pool: Pool, w: Weights): Item {
  let best = pool[0]!;
  let top = combinedScore(best.judged, w);
  for (let i = 1; i < pool.length; i++) {
    const it = pool[i]!;
    const s = combinedScore(it.judged, w);
    if (s > top || (s === top && before(it, best))) {
      best = it;
      top = s;
    }
  }
  return best;
}

export function buildMixMap(pool: Pool, weightsAt: (mix: Mix) => Weights): MixMap {
  if (pool.length === 0) return { runs: [], borders: "", territories: [], tones: {} };
  const lead = (x: number, y: number) => leaderFor(pool, weightsAt({ x, y }));

  // Fill: who leads at the centre of each cell, merged into runs per row.
  const cell = 100 / FILL;
  const grid: string[][] = [];
  for (let j = 0; j < FILL; j++) {
    const row: string[] = [];
    for (let i = 0; i < FILL; i++) row.push(lead((i + 0.5) * cell, (j + 0.5) * cell).paper.id);
    grid.push(row);
  }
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
  for (let j = 0; j < FILL; j++) {
    let start = 0;
    for (let i = 0; i < FILL; i++) {
      const id = grid[j]![i]!;
      area.set(id, (area.get(id) ?? 0) + 1);
      const s = sum.get(id) ?? [0, 0];
      sum.set(id, [s[0] + i, s[1] + j]);
      if (i + 1 < FILL) link(id, grid[j]![i + 1]!);
      if (j + 1 < FILL) link(id, grid[j + 1]![i]!);
      if (i + 1 === FILL || grid[j]![i + 1] !== id) {
        runs.push({ id, x: start * cell, y: j * cell, w: (i + 1 - start) * cell, h: cell });
        start = i + 1;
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
    .filter(([, n]) => n / (FILL * FILL) >= LABEL_SHARE)
    .map(([id, n]) => {
      const [sx, sy] = sum.get(id)!;
      // A curved territory's centre can fall outside it: then use its own cell nearest the centre.
      let ci = Math.round(sx / n - 0.5);
      let cj = Math.round(sy / n - 0.5);
      if (grid[cj]?.[ci] !== id) {
        let best = Infinity;
        for (let j = 0; j < FILL; j++)
          for (let i = 0; i < FILL; i++)
            if (grid[j]![i] === id) {
              const d = (i - sx / n) ** 2 + (j - sy / n) ** 2;
              if (d < best) [best, ci, cj] = [d, i, j];
            }
      }
      return { id, title: byId.get(id)!.paper.title, share: n / (FILL * FILL), tone: tone.get(id)!, x: (ci + 0.5) * cell, y: (cj + 0.5) * cell };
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
  const step = 100 / TRACE;
  const lead: Item[][] = [];
  for (let j = 0; j <= TRACE; j++) {
    const row: Item[] = [];
    for (let i = 0; i <= TRACE; i++) row.push(leaderFor(pool, weightsAt({ x: i * step, y: j * step })));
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
  const f = (n: number) => Number(n.toFixed(2));
  const parts: string[] = [];
  for (let j = 0; j < TRACE; j++) {
    for (let i = 0; i < TRACE; i++) {
      const x0 = i * step;
      const y0 = j * step;
      const x1 = x0 + step;
      const y1 = y0 + step;
      const c = [lead[j]![i]!, lead[j]![i + 1]!, lead[j + 1]![i + 1]!, lead[j + 1]![i]!];
      const corners: [number, number][] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      const hits: [number, number][] = [];
      for (let e = 0; e < 4; e++) {
        const a = c[e]!;
        const b = c[(e + 1) % 4]!;
        if (a !== b) hits.push(tie(...corners[e]!, ...corners[(e + 1) % 4]!, a, b));
      }
      if (hits.length === 2) parts.push(`M${f(hits[0]![0])} ${f(hits[0]![1])}L${f(hits[1]![0])} ${f(hits[1]![1])}`);
      else if (hits.length > 2) {
        const mx = hits.reduce((s, h) => s + h[0], 0) / hits.length;
        const my = hits.reduce((s, h) => s + h[1], 0) / hits.length;
        for (const h of hits) parts.push(`M${f(h[0])} ${f(h[1])}L${f(mx)} ${f(my)}`);
      }
    }
  }
  return parts.join("");
}
