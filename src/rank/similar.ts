/**
 * Personal ranking (ADR 0006): a reader's thumbs and saves lift new papers that share their
 * words with papers the reader liked, and push down ones like papers they disliked.
 * Word overlap is TF-IDF over title and abstract, compared by cosine similarity. It runs
 * locally: no API calls, deterministic, and cheap enough for a few thousand papers.
 */
import { RANK_CONFIG } from "@/config/industries";
import type { Paper } from "@/sources/arxiv/types";

/** Words too common in papers to say what one is about. */
const STOP = new Set(
  ("a an and are as at be by can for from has have in into is it its of on or our that the their this to we with " +
    "which these those using use used based via over under than then also both such not more most new show shows " +
    "propose proposed approach method methods paper results result study work model models data task tasks").split(" "),
);

/** Lowercased words of 3+ letters, minus stop words, plus each pair of neighbours ("prompt injection"). */
export function terms(text: string): string[] {
  const words = text.toLowerCase().match(/[a-z][a-z0-9-]{2,}/g)?.filter((w) => !STOP.has(w)) ?? [];
  const pairs = words.slice(1).map((w, n) => `${words[n]} ${w}`);
  return [...words, ...pairs];
}

type Vector = Map<string, number>;

/** TF-IDF vectors, unit length, for each paper; IDF is taken over these papers only. */
export function vectors(papers: readonly Pick<Paper, "id" | "title" | "abstract">[]): Map<string, Vector> {
  const counts = papers.map((p) => {
    const tf = new Map<string, number>();
    for (const t of terms(`${p.title} ${p.title} ${p.abstract}`)) tf.set(t, (tf.get(t) ?? 0) + 1); // the title counts twice
    return [p.id, tf] as const;
  });
  const df = new Map<string, number>();
  for (const [, tf] of counts) for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  const n = counts.length;
  const out = new Map<string, Vector>();
  for (const [id, tf] of counts) {
    const v: Vector = new Map();
    let norm = 0;
    for (const [t, c] of tf) {
      // terms in only one paper can't link two papers; skip them
      const d = df.get(t)!;
      if (d < 2) continue;
      const w = (1 + Math.log(c)) * Math.log(1 + n / d);
      v.set(t, w);
      norm += w * w;
    }
    norm = Math.sqrt(norm);
    if (norm > 0) for (const [t, w] of v) v.set(t, w / norm);
    out.set(id, v);
  }
  return out;
}

export function cosine(a: Vector, b: Vector): number {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [t, w] of small) dot += w * (big.get(t) ?? 0);
  return dot;
}

/** A reader's ratings: papers they liked (thumbs up or saved) and disliked (thumbs down). */
export type Taste = { liked: readonly Paper[]; disliked: readonly Paper[] };

export const hasTaste = (t: Taste): boolean => t.liked.length + t.disliked.length > 0;

/**
 * Points to add to each candidate's combined score: `weight` x (closest liked paper's similarity
 * minus closest disliked paper's), each similarity above `floor` rescaled to 0..1, so unrelated
 * papers get exactly 0. Candidates with no boost are left out of the map.
 */
export function personalBoost(
  candidates: readonly Pick<Paper, "id" | "title" | "abstract">[],
  taste: Taste,
  weight: number = RANK_CONFIG.personalWeight,
  floor: number = RANK_CONFIG.similarityFloor,
): Map<string, number> {
  const boost = new Map<string, number>();
  if (!hasTaste(taste) || weight === 0) return boost;
  const rated = new Map([...taste.liked, ...taste.disliked].map((p) => [p.id, p]));
  const vec = vectors([...new Map([...candidates.map((c) => [c.id, c] as const), ...rated]).values()]);
  const closest = (v: Vector, list: readonly Paper[]) =>
    list.reduce((best, p) => Math.max(best, Math.max(0, cosine(v, vec.get(p.id)!) - floor) / (1 - floor)), 0);
  for (const c of candidates) {
    const v = vec.get(c.id)!;
    const b = weight * (closest(v, taste.liked) - closest(v, taste.disliked));
    if (b !== 0) boost.set(c.id, b);
  }
  return boost;
}
