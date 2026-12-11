/**
 * Search across every stored, judged paper. A paper matches when each query word starts one of the
 * words of its title or abstract ("passkey" finds "passkeys", "eval" finds "evaluation"). Results are
 * ordered by how well they match, then by the reader's ranking (scores, thumbs and personal boost).
 */
import { INDUSTRIES, type Industry } from "@/config/industries";
import type { Paper } from "@/sources/arxiv/types";
import type { RankedItem } from "@/store/types";

/** A query needs a word of at least this many letters. */
export const MIN_WORD_LETTERS = 3;
/** Most results shown. */
export const MAX_RESULTS = 50;

/** English filler a query can't be about. Kept short: a search for "data" or "model" should work. */
const FILLER = new Set("a an and are as at be by for from in into is it of on or the to with about how what".split(" "));

const words = (text: string): string[] => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

export type Query = { kind: "empty" } | { kind: "short" } | { kind: "ok"; words: string[]; phrase: string };

/** Reads what was typed: nothing, too little to search on, or the words to look for. */
export function parseQuery(q: string | null | undefined): Query {
  const all = words(q ?? "");
  if (all.length === 0) return { kind: "empty" };
  const kept = [...new Set(all.filter((w) => !FILLER.has(w) && w.length >= MIN_WORD_LETTERS))];
  if (kept.length === 0) return { kind: "short" };
  // "passkeys" should find "passkey": drop a plural s, then match by prefix
  const stems = kept.map((w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
  return { kind: "ok", words: stems, phrase: all.join(" ") };
}

/**
 * How well a paper matches: 2 points per query word in the title, 1 per word only in the abstract,
 * and 1 more when the whole query appears as typed. 0 when any word is missing.
 */
export function matchScore(paper: Pick<Paper, "title" | "abstract">, query: Extract<Query, { kind: "ok" }>): number {
  const title = words(paper.title);
  const abstract = words(paper.abstract);
  let score = 0;
  for (const w of query.words) {
    if (title.some((t) => t.startsWith(w))) score += 2;
    else if (abstract.some((t) => t.startsWith(w))) score += 1;
    else return 0;
  }
  const text = ` ${[...title, ...abstract].join(" ")} `;
  if (query.words.length > 1 && text.includes(` ${query.phrase} `)) score += 1;
  return score;
}

/**
 * The matching items, best match first; among equal matches, in the order of `ranked` (the reader's
 * ranking of every item). Returns at most `limit` and how many matched in all.
 */
export function search(
  ranked: readonly RankedItem[],
  query: Extract<Query, { kind: "ok" }>,
  limit: number = MAX_RESULTS,
): { results: RankedItem[]; total: number } {
  const matched = ranked
    .map((item, order) => ({ item, order, score: matchScore(item.paper, query) }))
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order);
  return { results: matched.slice(0, limit).map((m) => m.item), total: matched.length };
}

/** The industries a paper belongs to, by its categories. */
export function industriesOf(categories: readonly string[]): Industry[] {
  return (Object.keys(INDUSTRIES) as Industry[]).filter((i) => (INDUSTRIES[i] as readonly string[]).some((c) => categories.includes(c)));
}
