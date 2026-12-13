/**
 * Search across every stored, judged paper, by meaning or by words. By meaning (ADR 0011), a paper matches
 * when its meaning vector is close enough to the query's, closest first; judged papers without a vector yet
 * follow, found by words. By words, a paper matches when each query word starts one of the words of its
 * title or abstract ("passkey" finds "passkeys", "eval" finds "evaluation"), best match first. Either way
 * the reader's ranking (scores, thumbs and personal boost) only breaks ties.
 */
import { INDUSTRIES, type Industry } from "@/config/industries";
import type { Paper } from "@/sources/arxiv/types";
import type { Item, RankedItem } from "@/store/types";
import { boostRanked } from "./rank";
import { hasTaste, personalBoost, type Taste } from "./similar";
import { readerRanked, type ReaderRanking } from "./top";

/** A query needs a word of at least this many letters. */
export const MIN_WORD_LETTERS = 3;
/** Most results shown. */
export const MAX_RESULTS = 50;

/** English filler a query can't be about. Kept short: a search for "data" or "model" should work. */
const FILLER = new Set("a an and are as at be by for from in into is it of on or the to with about how what".split(" "));

/** Lowercase words, accents and ligatures undone ("café" is "cafe", "ﬁne" is "fine"). */
const words = (text: string): string[] =>
  text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** A word worth searching for: 3+ letters, or 2+ with a digit ("5g", "3d"). */
const searchable = (w: string): boolean => !FILLER.has(w) && (w.length >= MIN_WORD_LETTERS || (w.length >= 2 && /\d/.test(w)));

const pluralS = (w: string): boolean => w.endsWith("s") && !/(ss|us|is)$/.test(w);

/** "passkeys" finds "passkey" too. Only where the rest is 4+ letters: shorter ones are in `shortPlural`. */
const stem = (w: string): string => (w.length >= 5 && pluralS(w) ? w.slice(0, -1) : w);

/** Four-letter words ending in s that aren't plurals. */
const NOT_PLURAL = new Set("news lens mars this does goes axis iris bias plus".split(" "));

/**
 * A plural of a three-letter word ("llms", "apis", "gpus"). Its singular matches only as a whole word,
 * so "llms" finds "LLM" without "news" finding "Newton".
 */
const shortPlural = (w: string): boolean => w.length === 4 && /[^s]s$/.test(w) && !NOT_PLURAL.has(w);

/** Whether a word of the paper matches a query word. */
const hits = (paperWord: string, w: string): boolean =>
  paperWord.startsWith(w) || (shortPlural(w) && paperWord === w.slice(0, -1));

/** `ignored`: words typed but not searched for (filler or too short), so the page can say so. */
export type Query = { kind: "empty" } | { kind: "short"; ignored: string[] } | { kind: "ok"; words: string[]; phrase: string; ignored: string[] };

/** Reads what was typed: nothing, too little to search on, or the words to look for. */
export function parseQuery(q: string | null | undefined): Query {
  const all = words(q ?? "");
  if (all.length === 0) return { kind: "empty" };
  const kept = [...new Set(all.filter(searchable))];
  const ignored = [...new Set(all.filter((w) => !searchable(w) && !FILLER.has(w)))];
  if (kept.length === 0) return { kind: "short", ignored };
  return { kind: "ok", words: [...new Set(kept.map(stem))], phrase: all.join(" "), ignored };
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
    if (title.some((t) => hits(t, w))) score += 2;
    else if (abstract.some((t) => hits(t, w))) score += 1;
    else return 0;
  }
  const text = ` ${[...title, ...abstract].join(" ")} `;
  if (query.words.length > 1 && text.includes(` ${query.phrase} `)) score += 1;
  return score;
}

/**
 * A search by meaning: the query's vector, the papers' vectors by id, and which papers count as close: those
 * within `gap` of the best match and at least `floor` (SEARCH_CONFIG).
 */
export type Meaning = { query: ArrayLike<number>; vectors: ReadonlyMap<string, ArrayLike<number>>; gap: number; floor: number };

/** The least closeness a paper needs, given every searched paper's closeness: within `gap` of the best, and at least `floor`. */
export function closenessCutoff(closenesses: Iterable<number>, rule: Pick<Meaning, "gap" | "floor">): number {
  return Math.max(rule.floor, Math.max(-Infinity, ...closenesses) - rule.gap);
}

/** How close two unit-length vectors are: their dot product, 1 for the same meaning. */
export function closeness(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let sum = 0;
  for (let k = 0; k < a.length; k++) sum += a[k]! * b[k]!;
  return sum;
}

/** `items` with a score above 0, best first; equal scores keep their order in `items`. */
function best(items: readonly RankedItem[], score: (item: RankedItem) => number): RankedItem[] {
  return items
    .map((item, order) => ({ item, order, score: score(item) }))
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map((m) => m.item);
}

/**
 * The matching items in the order of `ranked` (the reader's ranking of every item) where they tie. With
 * `meaning`, the papers close enough to the query (see `Meaning`), closest first, then those without a vector that match by
 * words; without it, the word matches, best first. Returns at most `limit`, how many matched in all, and how many of
 * those are close in meaning (`close`, the first ones; 0 by words).
 */
export function search(
  ranked: readonly RankedItem[],
  query: Extract<Query, { kind: "ok" }>,
  limit: number = MAX_RESULTS,
  meaning?: Meaning,
): Found {
  const byWords = (items: readonly RankedItem[]) => best(items, (item) => matchScore(item.paper, query));
  let matched: RankedItem[];
  let close: RankedItem[] = [];
  if (!meaning) {
    matched = byWords(ranked);
  } else {
    const { vectors } = meaning;
    const of = new Map<string, number>();
    for (const item of ranked) {
      const v = vectors.get(item.paper.id);
      if (v) of.set(item.paper.id, closeness(meaning.query, v));
    }
    // the best match among the papers searched sets the line, so it moves with the filters
    const cutoff = closenessCutoff(of.values(), meaning);
    // shifted so that every close paper scores above 0, and `best` keeps exactly those
    close = best(ranked, (item) => {
      const c = of.get(item.paper.id) ?? -Infinity;
      return c >= cutoff ? c - cutoff + 1 : 0;
    });
    matched = [...close, ...byWords(ranked.filter((item) => !vectors.has(item.paper.id)))];
  }
  return { results: matched.slice(0, limit), total: matched.length, close: close.length };
}

/** A search's results: at most the limit asked for, how many matched in all, and how many of those by meaning. */
export type Found = { results: RankedItem[]; total: number; close: number };

/**
 * Every item of `items` that matches, by meaning when `meaning` is given, else by words (see `search`). Equal
 * matches follow the reader's ranking: scores under the reader's mix (official weights without one) and thumbs,
 * then the personal ranking from `taste` (ADR 0006), which only the matches need.
 */
export function searchItems(
  items: readonly Item[],
  query: Extract<Query, { kind: "ok" }>,
  reader: Pick<ReaderRanking, "feedback" | "mix">,
  taste: Taste,
  meaning?: Meaning,
): Found {
  const found = search(readerRanked(items, reader), query, Infinity, meaning);
  if (!hasTaste(taste) || found.total === 0) return found;
  const boost = personalBoost(found.results.map((i) => i.paper), taste);
  return search(boostRanked(found.results, boost, found.total), query, Infinity, meaning);
}

/** The industries a paper belongs to, by its categories. */
export function industriesOf(categories: readonly string[]): Industry[] {
  return (Object.keys(INDUSTRIES) as Industry[]).filter((i) => (INDUSTRIES[i] as readonly string[]).some((c) => categories.includes(c)));
}
