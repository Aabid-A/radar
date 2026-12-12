import type { Store, Visit } from "@/store/types";

/**
 * A visit: one sitting with an industry's top list. Page views less than VISIT_GAP_MS apart are the same
 * visit, so reloading or changing a filter doesn't clear what was new when the visit began.
 */
export const VISIT_GAP_MS = 30 * 60 * 1000;

/**
 * Papers judged after this time are new to the reader: the end of the previous visit. Undefined on a
 * first visit, when nothing is marked new. `visit` is the record before the current page view.
 */
export function newCutoff(visit: Visit | undefined, now: Date): string | undefined {
  if (!visit) return undefined;
  const ended = now.getTime() - new Date(visit.lastSeen).getTime() > VISIT_GAP_MS;
  return (ended ? visit.lastSeen : visit.seenBefore) ?? undefined;
}

/** The record after a page view at `now`: a view after a gap starts a new visit. */
export function nextVisit(visit: Visit | undefined, now: Date): Visit {
  const at = now.toISOString();
  if (!visit) return { seenBefore: null, lastSeen: at };
  const ended = now.getTime() - new Date(visit.lastSeen).getTime() > VISIT_GAP_MS;
  return { seenBefore: ended ? visit.lastSeen : visit.seenBefore, lastSeen: at };
}

/** Whether an item was judged after the cutoff (never, without one). */
export const isNew = (judgedAt: string | undefined, cutoff: string | undefined): boolean =>
  cutoff !== undefined && judgedAt !== undefined && judgedAt > cutoff;

/** How many of `items` were judged after the cutoff. */
export const countNew = (items: readonly { judgedAt?: string }[], cutoff: string | undefined): number =>
  items.filter((i) => isNew(i.judgedAt, cutoff)).length;

/** Records a view of Today by `owner` at `now`: the one call the Today page makes. Returns the record before this view. */
export async function markTodayVisit(
  store: Pick<Store, "getTodayVisit" | "saveTodayVisit">,
  owner: { anonId: string } | { readerId: string },
  now: Date,
): Promise<Visit | undefined> {
  const before = await store.getTodayVisit(owner);
  await store.saveTodayVisit(owner, nextVisit(before, now));
  return before;
}
