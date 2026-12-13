/** Scores keyed by paper id. */
export type Scores = ReadonlyMap<string, number>;

/** One judge run measured against the owner's opportunity scores. */
export type RunResult = { spearman: number; top5: number };

/** Mean over runs, plus the run-to-run spread, as written to EVAL_OUTPUT. Scores are in points (Spearman × 100). */
export type EvalSummary = {
  score: number; // mean Spearman × 100, -100..100
  spread: number; // sample standard deviation of per-run Spearman × 100
  top5: number; // mean top-5 overlap, 0..1
  runs: RunResult[];
  papers: number;
};

/** 1-based ranks, ties sharing the average rank. */
function ranks(values: number[]): number[] {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(values.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]![0] === order[i]![0]) j++;
    for (let k = i; k <= j; k++) out[order[k]![1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  return out;
}

/** Linear correlation. 0 if either side is constant. */
export function pearson(x: number[], y: number[]): number {
  const n = x.length;
  const mx = x.reduce((s, v) => s + v, 0) / n;
  const my = y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (x[i]! - mx) * (y[i]! - my);
    sxx += (x[i]! - mx) ** 2;
    syy += (y[i]! - my) ** 2;
  }
  return sxx === 0 || syy === 0 ? 0 : sxy / Math.sqrt(sxx * syy);
}

/** Spearman rank correlation over the ids in `owner` (every one must be scored by `judge`). 0 if either side is constant. */
export function spearman(judge: Scores, owner: Scores): number {
  const ids = [...owner.keys()];
  const missing = ids.filter((id) => !judge.has(id));
  if (missing.length) throw new Error(`judge did not score: ${missing.join(", ")}`);
  if (ids.length < 2) return 0;
  return pearson(ranks(ids.map((id) => judge.get(id)!)), ranks(ids.map((id) => owner.get(id)!)));
}

/** Ids whose score is at least the k-th highest, so ties at the cut-off are all included. */
export function topK(scores: Scores, k: number): Set<string> {
  const sorted = [...scores.values()].sort((a, b) => b - a);
  const cut = sorted[Math.min(k, sorted.length) - 1];
  return new Set(cut === undefined ? [] : [...scores].filter(([, v]) => v >= cut).map(([id]) => id));
}

/** |judge top-k ∩ owner top-k| / size of the larger set: 1 only when the top sets match. */
export function topKOverlap(judge: Scores, owner: Scores, k = 5): number {
  const j = topK(judge, k);
  const o = topK(owner, k);
  const size = Math.max(j.size, o.size);
  return size === 0 ? 0 : [...j].filter((id) => o.has(id)).length / size;
}

export function measureRun(judge: Scores, owner: Scores): RunResult {
  return { spearman: spearman(judge, owner), top5: topKOverlap(judge, owner, 5) };
}

/** Mean Spearman and top-5 over runs, and the run-to-run spread (sample SD, 0 for one run). */
export function summarize(runs: RunResult[], papers: number): EvalSummary {
  if (runs.length === 0) throw new Error("no eval runs");
  const pts = runs.map((r) => r.spearman * 100);
  const mean = pts.reduce((s, v) => s + v, 0) / pts.length;
  const spread = pts.length < 2 ? 0 : Math.sqrt(pts.reduce((s, v) => s + (v - mean) ** 2, 0) / (pts.length - 1));
  return { score: mean, spread, top5: runs.reduce((s, r) => s + r.top5, 0) / runs.length, runs, papers };
}

/** How far the PR's score may fall below main's: multiplier × the larger spread, never below `min`. */
export function gateThreshold(prSpread: number, mainSpread: number, multiplier: number, min: number): number {
  return Math.max(min, multiplier * Math.max(prSpread, mainSpread));
}
