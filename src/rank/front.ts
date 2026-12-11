import { categoriesFor, INDUSTRIES, type Industry } from "@/config/industries";
import type { Store } from "@/store";
import type { RankedItem } from "@/store/types";
import { rankItems } from "./rank";
import { isNew } from "./visits";

/** `newCount`: papers judged since the reader's last visit to that industry, when there was one. */
export type FrontEntry = { industry: Industry; top?: RankedItem; newCount?: number };

/**
 * For each industry, its most relevant paper of everything stored (as its top list ranks it), or none yet,
 * and with `cutoffs` (by industry, from newCutoff) how many papers are new since the last visit.
 */
export async function frontPage(store: Store, cutoffs: ReadonlyMap<string, string> = new Map()): Promise<FrontEntry[]> {
  const feedback = await store.feedbackTotals();
  const out: FrontEntry[] = [];
  for (const industry of Object.keys(INDUSTRIES) as Industry[]) {
    const items = await store.listItems({ categories: categoriesFor([industry]) });
    const [top] = rankItems(items, 1, feedback);
    const cutoff = cutoffs.get(industry);
    out.push({ industry, top, ...(cutoff === undefined ? {} : { newCount: items.filter((i) => isNew(i.judgedAt, cutoff)).length }) });
  }
  return out;
}
