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

type Counts = Map<string, number>;

/** Term counts of a paper; the title counts twice. */
const countTerms = (p: Pick<Paper, "title" | "abstract">): Counts => {
  const tf: Counts = new Map();
  for (const t of terms(`${p.title} ${p.title} ${p.abstract}`)) tf.set(t, (tf.get(t) ?? 0) + 1);
  return tf;
};

/**
 * Cosine similarity of each paper to each of a few `rated` papers, by TF-IDF with IDF over all
 * the papers given. Terms in only one paper are skipped: they can't link two papers. Only the
 * rated papers get full vectors; every other paper is visited once for its length and its
 * overlap with the rated papers' terms, which keeps this fast for thousands of papers.
 */
export function similarities(
  papers: readonly Pick<Paper, "id" | "title" | "abstract">[],
  rated: readonly string[],
): Map<string, number[]> {
  const counts = new Map(papers.map((p) => [p.id, countTerms(p)]));
  const df = new Map<string, number>();
  for (const tf of counts.values()) for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
  const n = counts.size;
  const weight = (t: string, c: number) => {
    const d = df.get(t) ?? 0;
    return d < 2 ? 0 : (1 + Math.log(c)) * Math.log(1 + n / d);
  };
  const length = (tf: Counts) => {
    let sum = 0;
    for (const [t, c] of tf) sum += weight(t, c) ** 2;
    return Math.sqrt(sum);
  };
  // term -> [rated index, that paper's unit weight]
  const index = new Map<string, [number, number][]>();
  rated.forEach((id, r) => {
    const tf = counts.get(id);
    if (!tf) return;
    const len = length(tf);
    if (len === 0) return;
    for (const [t, c] of tf) {
      const w = weight(t, c);
      if (w > 0) index.set(t, [...(index.get(t) ?? []), [r, w / len]]);
    }
  });
  const out = new Map<string, number[]>();
  for (const [id, tf] of counts) {
    const dots = new Array<number>(rated.length).fill(0);
    let sum = 0;
    for (const [t, c] of tf) {
      const w = weight(t, c);
      if (w === 0) continue;
      sum += w * w;
      const hits = index.get(t);
      if (hits) for (const [r, rw] of hits) dots[r]! += w * rw;
    }
    const len = Math.sqrt(sum);
    out.set(id, len === 0 ? dots.map(() => 0) : dots.map((d) => d / len));
  }
  return out;
}

/** A reader's ratings: papers they liked (thumbs up or saved) and disliked (thumbs down). */
export type Taste = { liked: readonly Paper[]; disliked: readonly Paper[] };

export const hasTaste = (t: Taste): boolean => t.liked.length + t.disliked.length > 0;

/**
 * Points to add to each candidate's combined score: `weight` x (closest liked paper's similarity
 * minus closest disliked paper's), each similarity above `floor` rescaled to 0..1, so unrelated
 * papers get exactly 0. A liked paper gains nothing: the reader already has it, so neither its own
 * like nor another liked paper lifts it (#136). It is still pushed down by disliked papers, and a
 * disliked paper by its own thumbs-down. Candidates with no boost are left out of the map.
 */
export function personalBoost(
  candidates: readonly Pick<Paper, "id" | "title" | "abstract">[],
  taste: Taste,
  weight: number = RANK_CONFIG.personalWeight,
  floor: number = RANK_CONFIG.similarityFloor,
): Map<string, number> {
  const boost = new Map<string, number>();
  if (!hasTaste(taste) || weight === 0) return boost;
  const ratedIds = [...taste.liked, ...taste.disliked].map((p) => p.id);
  const all = new Map<string, Pick<Paper, "id" | "title" | "abstract">>([...taste.liked, ...taste.disliked].map((p) => [p.id, p]));
  for (const c of candidates) all.set(c.id, c);
  const sims = similarities([...all.values()], ratedIds);
  const likedCount = taste.liked.length;
  const likedIds = new Set(taste.liked.map((p) => p.id));
  const scaled = (x: number) => Math.max(0, x - floor) / (1 - floor);
  for (const c of candidates) {
    const s = sims.get(c.id)!;
    const like = likedIds.has(c.id) ? 0 : Math.max(0, ...s.slice(0, likedCount).map(scaled));
    const dislike = Math.max(0, ...s.slice(likedCount).map(scaled));
    const b = weight * (like - dislike);
    if (b !== 0) boost.set(c.id, b);
  }
  return boost;
}
