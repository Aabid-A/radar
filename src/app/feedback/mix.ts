import { redirect } from "next/navigation";
import { isPersonal } from "@/config/mode";
import { formatMix, parseMix, type Mix } from "@/rank/mix";
import type { Store } from "@/store/types";
import type { Owner } from "./owner";

type Query = Record<string, string | string[] | undefined>;

/**
 * The mix a page ranks with. In personal mode it is the reader's stored mix, the same on every device
 * (#94): a link with `?mix=` stores its mix and the page loads again without it, so an old link left open
 * on one device can't undo a change made on another. Elsewhere it is the link's mix, as before.
 */
export async function readerMix(store: Store, owner: Owner | undefined, path: string, query: Query): Promise<Mix | undefined> {
  const raw = typeof query.mix === "string" ? query.mix : undefined;
  if (!isPersonal() || !owner) return parseMix(raw);
  if (query.mix !== undefined) {
    const linked = parseMix(raw);
    if (linked) await store.saveMix(owner, formatMix(linked));
    const rest = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (k !== "mix") for (const one of [v ?? []].flat()) rest.append(k, one);
    const q = rest.toString();
    redirect(q ? `${path}?${q}` : path);
  }
  return parseMix(await store.getMix(owner));
}
