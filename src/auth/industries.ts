import { RETIRED_INDUSTRY_LABELS } from "@/config/industries";
import { isIndustry } from "@/rank/rank";
import type { Store } from "@/store/types";

/** The names of a reader's chosen industries that Radar no longer covers. */
export const retiredChoices = (chosen: readonly string[]): string[] =>
  chosen.filter((i) => !isIndustry(i)).map((i) => RETIRED_INDUSTRY_LABELS[i] ?? i);

/** "A", "A and B", "A, B and C". */
export const listNames = (names: readonly string[]): string =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** Save a reader's industries. Unknown names are rejected, not dropped. */
export async function chooseIndustries(store: Store, readerId: string, chosen: string[]): Promise<string[]> {
  const bad = chosen.filter((i) => !isIndustry(i));
  if (bad.length > 0) throw new Error(`Unknown industry: ${bad.join(", ")}`);
  await store.setIndustries(readerId, chosen);
  return [...new Set(chosen)];
}
