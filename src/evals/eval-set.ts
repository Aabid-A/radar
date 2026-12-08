import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseCsv } from "./csv";
import { columns, parseRatings, ratingOf, RATINGS_HEADER, type Rating } from "./ratings";
import { TO_RATE_HEADER } from "./sample";

export const SEEDS_HEADER = ["id", "title", "abstract", "link", ...RATINGS_HEADER.slice(1)] as const;

/** A paper in the eval set: its text for the judge plus the owner's rating. */
export type EvalPaper = Rating & { title: string; abstract: string; link: string; source: "sample" | "seed" };

type Files = { toRate: string; ratings: string; seeds: string };

/** Hand-picked papers in seeds.csv, rated rows only. Each row carries its own text, so seeds needn't be in the store. */
export function parseSeeds(text: string): EvalPaper[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  const [id, title, abstract, link, ...rating] = columns(header, SEEDS_HEADER, "seeds.csv") as [number, number, number, number, ...number[]];
  return rows.flatMap((r) => {
    const rated = ratingOf(r, [id, ...rating]);
    const t = (r[title] ?? "").trim();
    const a = (r[abstract] ?? "").trim();
    if (!rated || !t || !a) return [];
    return [{ ...rated, title: t, abstract: a, link: (r[link] ?? "").trim(), source: "seed" as const }];
  });
}

/**
 * The eval set: rated papers from ratings.csv (text from to-rate.csv) plus rated seeds.
 * Seeds come first, then samples in ratings order. Throws if a rated sample has no
 * text in to-rate.csv or an id appears twice.
 */
export function buildEvalSet({ toRate, ratings, seeds }: Files): EvalPaper[] {
  const [header, ...rows] = parseCsv(toRate);
  const text = new Map<string, { title: string; abstract: string; link: string }>();
  if (header) {
    const [id, title, abstract, link] = columns(header, TO_RATE_HEADER, "to-rate.csv") as [number, number, number, number];
    for (const r of rows) text.set((r[id] ?? "").trim(), { title: r[title] ?? "", abstract: r[abstract] ?? "", link: r[link] ?? "" });
  }
  const samples = parseRatings(ratings).map((r): EvalPaper => {
    const t = text.get(r.id);
    if (!t) throw new Error(`rated paper ${r.id} has no text in to-rate.csv`);
    return { ...r, ...t, source: "sample" };
  });
  const set = [...parseSeeds(seeds), ...samples];
  const seen = new Set<string>();
  for (const p of set) {
    if (seen.has(p.id)) throw new Error(`paper ${p.id} is in the eval set twice (seeds.csv and ratings.csv?)`);
    seen.add(p.id);
  }
  return set;
}

/** Read the eval set from an evals/ directory. Missing files count as empty. */
export function loadEvalSet(dir: string): EvalPaper[] {
  const read = (f: string) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8") : "");
  return buildEvalSet({ toRate: read("to-rate.csv"), ratings: read("ratings.csv"), seeds: read("seeds.csv") });
}

/** At most `max` papers: seeds first, then samples, in file order. */
export function capEvalSet(set: EvalPaper[], max: number): EvalPaper[] {
  return set.slice(0, Math.max(0, max));
}
