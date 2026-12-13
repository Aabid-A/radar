import { parseCsv } from "./csv";

export const RATINGS_HEADER = ["id", "opportunity", "difficulty", "barriers", "why"] as const;

/** One owner rating. `barriers` (regulation, data access, hardware) is optional: null until filled in. */
export type Rating = { id: string; opportunity: number; difficulty: number; barriers: number | null; why: string };

export const isScore = (v: string) => /^[1-5]$/.test(v.trim());

/** Column positions for `names` in a header row; throws naming `file` if any is missing. */
export function columns<T extends readonly string[]>(header: string[], names: T, file: string): number[] {
  const idx = names.map((n) => header.map((h) => h.trim()).indexOf(n));
  if (idx.includes(-1)) throw new Error(`${file} header must include: ${names.join(",")}`);
  return idx;
}

/**
 * Rating fields of a row, or null when the row isn't rated (id, opportunity 1-5, difficulty 1-5 and why needed). The owner
 * rates 1-5 while the judge scores 1-10 (ADR 0013): the eval compares orders only, so the scales needn't match.
 */
export function ratingOf(row: string[], [id, opp, diff, bar, why]: number[]): Rating | null {
  const get = (i: number | undefined) => (i === undefined ? "" : (row[i] ?? "").trim());
  const barriers = get(bar);
  if (!get(id) || !isScore(get(opp)) || !isScore(get(diff)) || !get(why)) return null;
  if (barriers !== "" && !isScore(barriers)) return null;
  return {
    id: get(id),
    opportunity: Number(get(opp)),
    difficulty: Number(get(diff)),
    barriers: barriers === "" ? null : Number(barriers),
    why: get(why),
  };
}

/** Rated rows of ratings.csv. Unrated or invalid rows are ignored. */
export function parseRatings(text: string): Rating[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  const idx = columns(header, RATINGS_HEADER, "ratings.csv");
  return rows.map((r) => ratingOf(r, idx)).filter((r): r is Rating => r !== null);
}
