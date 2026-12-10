import { INDUSTRIES, RANK_CONFIG, type Industry } from "@/config/industries";
import type { Store } from "@/store";
import { itemsFor, rankItems } from "./rank";

/** Publish the briefing for each industry and week. A briefing that already exists is left as it is. */
export async function publishBriefings(
  store: Store,
  week: string,
  industries: Industry[] = Object.keys(INDUSTRIES) as Industry[],
): Promise<{ published: Industry[]; kept: Industry[]; empty: Industry[] }> {
  await store.migrate();
  const all = await store.listItems();
  const feedback = await store.feedbackTotals();
  const out = { published: [] as Industry[], kept: [] as Industry[], empty: [] as Industry[] };
  for (const industry of industries) {
    if (await store.getBriefing(industry, week)) {
      out.kept.push(industry);
      continue;
    }
    const pool = rankItems(itemsFor(all, industry, week), RANK_CONFIG.candidatePoolSize, feedback);
    const ranked = pool.slice(0, RANK_CONFIG.briefingSize);
    if (ranked.length === 0) out.empty.push(industry);
    else if (await store.publishBriefing(industry, week, ranked, pool.slice(RANK_CONFIG.briefingSize))) out.published.push(industry);
    else out.kept.push(industry);
  }
  return out;
}
