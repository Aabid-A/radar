import type { Store } from "@/store/types";
import type { Owner } from "./owner";

/** What this owner has already done to papers: `given` holds "<paperId>:<kind>", `hidden` the paper ids marked Not for me. */
export async function loadReactions(store: Store, owner: Owner | undefined): Promise<{ given: Set<string>; hidden: Set<string> }> {
  if (!owner) return { given: new Set(), hidden: new Set() };
  const given = new Set((await store.listFeedback(owner)).map((f) => `${f.paperId}:${f.kind}`));
  return { given, hidden: new Set(await store.listHidden(owner)) };
}
