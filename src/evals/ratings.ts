import { parseCsv } from "./csv";

export const RATINGS_HEADER = ["id", "opportunity", "difficulty", "why"] as const;

export type Rating = { id: string; opportunity: number; difficulty: number; why: string };

const isScore = (v: string) => /^[1-5]$/.test(v.trim());

/** Rows of ratings.csv with id, opportunity 1-5, difficulty 1-5 and a why filled in. Others are ignored. */
export function parseRatings(text: string): Rating[] {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  const col = (name: string) => header.map((h) => h.trim()).indexOf(name);
  const idx = RATINGS_HEADER.map(col);
  if (idx.includes(-1)) throw new Error(`ratings.csv header must be: ${RATINGS_HEADER.join(",")}`);
  const [id, opp, diff, why] = idx as [number, number, number, number];
  return rows
    .filter((r) => r[id]?.trim() && isScore(r[opp] ?? "") && isScore(r[diff] ?? "") && r[why]?.trim())
    .map((r) => ({
      id: r[id]!.trim(),
      opportunity: Number(r[opp]),
      difficulty: Number(r[diff]),
      why: r[why]!.trim(),
    }));
}
