import { RANK_CONFIG } from "@/config/industries";
import type { Item, RankedItem } from "@/store/types";
import { mixToWeights } from "./mix";
import { rankItems, rerank, type Weights } from "./rank";

/** How far back a top list looks. */
export const SINCE = {
  any: { label: "Any time", days: undefined },
  month: { label: "Past month", days: 30 },
  week: { label: "Past week", days: 7 },
} as const;
export type Since = keyof typeof SINCE;

export const parseSince = (s: string | undefined): Since => (s === "month" || s === "week" ? s : "any");

/** The earliest publication date a top list includes (ISO date), or undefined for any time. */
export function sinceDate(since: Since, now: Date = new Date()): string | undefined {
  const days = SINCE[since].days;
  return days === undefined ? undefined : new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Points across the mix pad whose top papers join the candidates: a GRID x GRID lattice, corners included. */
const GRID = 5;

/**
 * An industry's top list: the best `size` papers by the official weights and reader thumbs,
 * plus candidates for readers' own mixes. A briefing freezes 30 papers for this; a top list
 * can draw on every stored paper, so instead it keeps whoever ranks in the top `size`
 * anywhere on a lattice across the pad. That keeps the pool small enough to send to the
 * browser while any mix still finds its own top papers.
 */
export function topList(
  items: Item[],
  defaults: Weights,
  feedback: ReadonlyMap<string, number>,
  size: number = RANK_CONFIG.briefingSize,
): { items: RankedItem[]; candidates: RankedItem[] } {
  const byId = new Map(items.map((i) => [i.paper.id, i]));
  const official = rankItems(items, size, feedback);
  const chosen = new Set(official.map((i) => i.paper.id));
  const extra = new Map<string, Item>();
  const consider = (list: RankedItem[]) => {
    for (const r of list) if (!chosen.has(r.paper.id)) extra.set(r.paper.id, byId.get(r.paper.id)!);
  };
  consider(rankItems(items, RANK_CONFIG.candidatePoolSize, feedback));
  for (let gy = 0; gy < GRID; gy++) {
    for (let gx = 0; gx < GRID; gx++) {
      consider(rerank(items, mixToWeights({ x: (gx * 100) / (GRID - 1), y: (gy * 100) / (GRID - 1) }, defaults), size));
    }
  }
  const candidates = rankItems([...extra.values()], extra.size, feedback).map((i) => ({ ...i, rank: i.rank + official.length }));
  return { items: official, candidates };
}
