"use server";

import { feedbackOwner } from "@/app/feedback/owner";
import { markTodayVisit } from "@/rank/visits";
import { openStoreFromEnv } from "@/store";

/**
 * Records a view of Today by this browser (or signed-in reader) now. Never throws: a visit that can't be
 * recorded is logged, and the page carries on (the next view tries again).
 */
export async function markToday(): Promise<{ recorded: boolean }> {
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    const owner = await feedbackOwner(store, true);
    if (!owner) {
      console.error("Today visit not recorded: no reader or browser id");
      return { recorded: false };
    }
    await markTodayVisit(store, owner, new Date());
    return { recorded: true };
  } catch (err) {
    console.error("Today visit not recorded:", err);
    return { recorded: false };
  } finally {
    await store.close();
  }
}
