"use server";

import { feedbackOwner } from "@/app/feedback/owner";
import { isIndustry } from "@/rank/rank";
import { nextVisit } from "@/rank/visits";
import { openStoreFromEnv } from "@/store";

/** Records that this browser (or signed-in reader) viewed an industry's top list now. */
export async function markVisit(industry: string): Promise<void> {
  if (!isIndustry(industry)) return;
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    const owner = (await feedbackOwner(store, true))!;
    const before = (await store.listVisits(owner)).get(industry);
    await store.saveVisit(owner, industry, nextVisit(before, new Date()));
  } finally {
    await store.close();
  }
}
