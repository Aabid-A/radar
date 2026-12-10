import { categoriesFor, INDUSTRIES, type Industry } from "@/config/industries";
import type { Store } from "@/store";
import type { RankedItem } from "@/store/types";
import { rankItems } from "./rank";

export type FrontEntry = { industry: Industry; top?: RankedItem };

/** For each industry, its most relevant paper of everything stored (as its top list ranks it), or none yet. */
export async function frontPage(store: Store): Promise<FrontEntry[]> {
  const feedback = await store.feedbackTotals();
  const out: FrontEntry[] = [];
  for (const industry of Object.keys(INDUSTRIES) as Industry[]) {
    const [top] = rankItems(await store.listItems({ categories: categoriesFor([industry]) }), 1, feedback);
    out.push({ industry, top });
  }
  return out;
}
