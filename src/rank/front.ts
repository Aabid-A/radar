import { INDUSTRIES, type Industry } from "@/config/industries";
import type { Store } from "@/store";
import type { RankedItem } from "@/store/types";

export type FrontEntry = { industry: Industry; week: string; top: RankedItem } | { industry: Industry; week?: undefined; top?: undefined };

/** For each industry, the top item of its latest published briefing, or none if it has no briefing. */
export async function frontPage(store: Store): Promise<FrontEntry[]> {
  const out: FrontEntry[] = [];
  for (const industry of Object.keys(INDUSTRIES) as Industry[]) {
    const [week] = await store.listBriefingWeeks(industry);
    const top = week ? (await store.getBriefing(industry, week))?.items[0] : undefined;
    out.push(week && top ? { industry, week, top } : { industry });
  }
  return out;
}
