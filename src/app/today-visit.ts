"use server";

import { feedbackOwner } from "@/app/feedback/owner";
import { markTodayVisit } from "@/rank/visits";
import { openStoreFromEnv } from "@/store";

/** Records a view of Today by this browser (or signed-in reader) now. */
export async function markToday(): Promise<void> {
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    await markTodayVisit(store, (await feedbackOwner(store, true))!, new Date());
  } finally {
    await store.close();
  }
}
