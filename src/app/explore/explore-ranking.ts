/**
 * Explore's ranking for one reader, shared by Explore and the paper page, so a paper has the same overall
 * score on both. Today loads its reader here too (loadListReader).
 */
import { RANK_CONFIG } from "@/config/industries";
import type { Mix } from "@/rank/mix";
import { hasTaste, personalBoost, type Taste } from "@/rank/similar";
import { reachable } from "@/rank/top";
import type { Item, Store } from "@/store/types";
import { readerMix } from "@/app/feedback/mix";
import type { Owner } from "@/app/feedback/owner";
import type { loadReactions } from "@/app/feedback/reactions";
import { beforeHiding, rowFacts, type TodayRow } from "@/app/today-view";
import { exploreList, MAX_ROWS, PAGE_SIZE, undoSince, weightsOf } from "./explore-view";

/** What Explore and Today know about the reader they rank for. */
export type ListReader = {
  taste: Taste;
  /** Paper id -> net thumbs. */
  feedback: ReadonlyMap<string, number>;
  /** Every paper the reader marked Not for me. */
  hidden: ReadonlySet<string>;
  /** Those hidden in the last few minutes: kept in place with Undo, ranked as before the press. */
  hiddenNow: ReadonlySet<string>;
  mix?: Mix;
};

type Reactions = Awaited<ReturnType<typeof loadReactions>>;

/** Reads what Explore and Today rank by. It writes nothing. */
export async function loadListReader(store: Store, owner: Owner | undefined, reactions: Reactions, mix: Mix | undefined, now: Date): Promise<ListReader> {
  const since = undoSince(now);
  const hiddenNow = new Set(owner ? await store.listHidden(owner, since) : []);
  // saved papers matter only while a Not for me shows Undo
  const saved = owner && hiddenNow.size > 0 ? (await store.listSaved(owner)).filter((s) => s.status !== "dropped").map((s) => s.paper) : [];
  const { taste, feedback } = beforeHiding(
    owner ? await store.listTaste(owner) : { liked: [], disliked: [] },
    await store.feedbackTotals(),
    hiddenNow,
    new Set(owner ? await store.thumbsDownSince(owner, since) : []),
    owner !== undefined && "readerId" in owner,
    saved,
  );
  return { taste, feedback, hidden: reactions.hidden, hiddenNow, mix };
}

/**
 * `items` in the reader's order. `limit` is how many rows the page shows: only papers a boost could bring
 * into those get one (ADR 0006). `rows` holds every paper, `visible` the items that aren't hidden or still
 * show Undo.
 */
export function exploreRanking(
  items: readonly Item[],
  reader: ListReader,
  limit: number,
): { rows: TodayRow[]; total: number; visible: Item[]; boost?: ReadonlyMap<string, number> } {
  const { taste, feedback, hidden, hiddenNow, mix } = reader;
  const visible = items.filter((i) => !hidden.has(i.paper.id) || hiddenNow.has(i.paper.id));
  let boost: ReadonlyMap<string, number> | undefined;
  if (hasTaste(taste)) {
    const near = reachable(visible, feedback, undefined, RANK_CONFIG.personalWeight, limit);
    boost = personalBoost(visible.filter((i) => near.has(i.paper.id)).map((i) => i.paper), taste);
  }
  return { ...exploreList(items, { feedback, boost, mix, hidden }, hiddenNow, Infinity), visible, boost };
}

/**
 * The overall score a paper's row has in Explore when `items` is every stored paper. Explore's boosts depend
 * on how many rows it shows, so this ranks for the page that reaches the paper (the longest page for papers
 * past it). A hidden paper gets the score it would have if it were still listed.
 */
export function scoreInExplore(items: readonly Item[], reader: ListReader, paperId: string): number | undefined {
  const listed = reader.hidden.has(paperId) ? { ...reader, hiddenNow: new Set([...reader.hiddenNow, paperId]) } : reader;
  let limit = PAGE_SIZE;
  for (;;) {
    const { rows } = exploreRanking(items, listed, limit);
    const n = rows.findIndex((r) => r.item.paper.id === paperId);
    if (n < 0) return undefined;
    if (n < limit || limit >= MAX_ROWS) return rowFacts(rows[n]!.item, weightsOf(reader.mix)).score;
    limit = Math.min(MAX_ROWS, Math.ceil((n + 1) / PAGE_SIZE) * PAGE_SIZE);
  }
}

/** A paper's overall score for its own page: the one its row has in Explore with no filters, under the reader's stored mix. */
export async function loadExploreScore(store: Store, owner: Owner | undefined, reactions: Reactions, paperId: string, now: Date): Promise<number | undefined> {
  const mix = await readerMix(store, owner, "/explore", {}); // no link, so this only reads the stored mix
  const reader = await loadListReader(store, owner, reactions, mix, now);
  return scoreInExplore(await store.listItems(), reader, paperId);
}
