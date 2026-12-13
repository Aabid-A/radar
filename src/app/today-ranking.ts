/** Today's list for one reader, read from the store: what the page shows, with the clock passed in. */
import type { Industry } from "@/config/industries";
import type { Mix } from "@/rank/mix";
import { hasTaste, personalBoost } from "@/rank/similar";
import { dayCutoff, daysBeforeCutoff, FILL_DAYS } from "@/rank/today";
import type { Store } from "@/store/types";
import { loadListReader } from "@/app/explore/explore-ranking";
import type { Owner } from "@/app/feedback/owner";
import type { loadReactions } from "@/app/feedback/reactions";
import { todayList, type TodayList } from "./today-view";

/** Reads the latest day's papers, and those of the days that may fill in for a short one, and ranks them for the reader. It writes nothing, so a view never changes the next one. */
export async function loadToday(
  store: Store,
  owner: Owner | undefined,
  reactions: Awaited<ReturnType<typeof loadReactions>>,
  { industry, mix }: { industry?: Industry; mix?: Mix },
  now: Date,
): Promise<TodayList> {
  const latest = await store.latestJudgedAt();
  // this query only narrows the candidates; todayItems decides the day and what fills in
  const items = latest === undefined ? [] : await store.listItems({ judgedAfter: daysBeforeCutoff(latest, FILL_DAYS) });
  const { taste, feedback, hidden, hiddenNow } = await loadListReader(store, owner, reactions, mix, now);
  // the boost's word weights depend on the papers it compares, so the latest day's papers get theirs from that day alone,
  // as before #155, and a full day ranks exactly as it did; the papers that may fill in get theirs among themselves
  const cutoff = latest === undefined ? undefined : dayCutoff(latest);
  const boostOf = (on: typeof items) => personalBoost(on.map((i) => i.paper), taste);
  const boost = hasTaste(taste)
    ? new Map([...boostOf(items.filter((i) => i.judgedAt! <= cutoff!)), ...boostOf(items.filter((i) => i.judgedAt! > cutoff!))])
    : undefined;
  return todayList(items, now, { feedback, boost, hidden, industry, mix }, hiddenNow);
}
