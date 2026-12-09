import { isIndustry } from "@/rank/rank";
import type { Store } from "@/store/types";

/** Save a reader's industries. Unknown names are rejected, not dropped. */
export async function chooseIndustries(store: Store, readerId: string, chosen: string[]): Promise<string[]> {
  const bad = chosen.filter((i) => !isIndustry(i));
  if (bad.length > 0) throw new Error(`Unknown industry: ${bad.join(", ")}`);
  await store.setIndustries(readerId, chosen);
  return [...new Set(chosen)];
}
