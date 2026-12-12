/** Today's list for one reader, read from the store: what the page shows, with the clock passed in. */
import type { Industry } from "@/config/industries";
import type { Mix } from "@/rank/mix";
import { hasTaste, personalBoost } from "@/rank/similar";
import { dayCutoff } from "@/rank/today";
import type { Store } from "@/store/types";
import { loadListReader } from "@/app/explore/explore-ranking";
import type { Owner } from "@/app/feedback/owner";
import type { loadReactions } from "@/app/feedback/reactions";
import { todayList, type TodayList } from "./today-view";

/** Reads the latest day's papers and ranks them for the reader. It writes nothing, so a view never changes the next one. */
export async function loadToday(
  store: Store,
  owner: Owner | undefined,
  reactions: Awaited<ReturnType<typeof loadReactions>>,
  { industry, mix }: { industry?: Industry; mix?: Mix },
  now: Date,
): Promise<TodayList> {
  const latest = await store.latestJudgedAt();
  // this query only narrows the candidates; todayItems decides the day
  const items = latest === undefined ? [] : await store.listItems({ judgedAfter: dayCutoff(latest) });
  const { taste, feedback, hidden, hiddenNow } = await loadListReader(store, owner, reactions, mix, now);
  const boost = hasTaste(taste) ? personalBoost(items.map((i) => i.paper), taste) : undefined;
  return todayList(items, now, { feedback, boost, hidden, industry, mix }, hiddenNow);
}
