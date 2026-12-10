"use client";

import { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { useSearchParams } from "next/navigation";
import { MixPad } from "@/app/components/MixPad";
import { readStored, writeStored } from "@/app/components/browser-storage";
import { formatMix, MIX_KEY, mixToWeights, parseMix, presetPoints, sameMix, type Mix } from "@/rank/mix";
import { buildMixMap, leaderFor } from "@/rank/mix-map";
import { rerank, type Weights } from "@/rank/rank";
import { applyView, DEFAULT_VIEW, MAX_LEVEL, parseStoredView, parseView, serializeView, VIEW_KEY, VIEW_PARAMS, viewParams, type View } from "@/rank/view";
import type { RankedItem } from "@/store/types";

const LEVELS = [5, 4, 3, 2, 1];

const noSubscribe = () => () => {};

/** Reads one stored value after hydration (the server and the first client render see null). */
function useStored(key: string): string | null {
  return useSyncExternalStore(noSubscribe, () => readStored(key), () => null);
}

/** Slides list items from their old place to their new one when the order changes. */
function useReorderMotion(list: RefObject<HTMLOListElement | null>, order: string, enabled: boolean) {
  const last = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const style = getComputedStyle(document.documentElement);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = parseFloat(style.getPropertyValue("--duration-move")) || 0;
    const easing = style.getPropertyValue("--ease").trim() || "ease-out";
    const next = new Map<string, number>();
    for (const child of Array.from(el.children) as HTMLElement[]) {
      const id = child.dataset.id;
      if (!id) continue;
      const top = child.offsetTop;
      next.set(id, top);
      const before = last.current.get(id);
      if (enabled && !still && duration > 0 && before !== undefined && before !== top) {
        child.animate([{ transform: `translateY(${before - top}px)` }, { transform: "translateY(0)" }], { duration, easing });
      }
    }
    last.current = next;
  }, [list, order, enabled]);
}

/**
 * The briefing list with the reader's mix and limits. The link wins over what this browser
 * remembers, so a shared link shows the same view. The published briefing never changes.
 */
export function Briefing({
  official,
  candidates,
  defaults,
  cards,
  aside,
}: {
  official: RankedItem[];
  candidates: RankedItem[];
  defaults: Weights;
  cards: Record<string, ReactNode>;
  aside: ReactNode;
}) {
  const params = useSearchParams();
  const storedMix = useStored(MIX_KEY);
  const storedView = useStored(VIEW_KEY);
  const presets = presetPoints(defaults);
  const officialPoint = presets[0]!.mix;

  const urlMix = parseMix(params.get("mix"));
  const urlHasView = VIEW_PARAMS.some((k) => params.has(k));
  const [mixDraft, setMixDraft] = useState<Mix | null>(null);
  const [viewDraft, setViewDraft] = useState<View | null>(null);
  const mix = mixDraft ?? (params.has("mix") ? (urlMix ?? officialPoint) : (parseMix(storedMix) ?? officialPoint));
  const view = viewDraft ?? (urlHasView ? parseView(params) : parseStoredView(storedView));

  const pool = useMemo(() => [...official, ...candidates], [official, candidates]);
  // The weights at any point, exactly as the list uses them, so map and list always agree.
  const weightsFor = useCallback((m: Mix) => (sameMix(m, officialPoint) ? defaults : mixToWeights(m, defaults)), [officialPoint.x, officialPoint.y, defaults]); // eslint-disable-line react-hooks/exhaustive-deps
  // The map depends only on the frozen papers, so it is worked out once per briefing.
  const map = useMemo(() => buildMixMap(pool, weightsFor), [pool, weightsFor]);
  const isOfficial = sameMix(mix, officialPoint);
  const weights = weightsFor(mix);
  const ranked = isOfficial ? official : rerank(pool, weights, official.length);
  // The territory under the point. At the official point the published list can differ
  // from it (reader thumbs count there); the caption names the list's own first paper.
  const leaderId = pool.length > 0 ? leaderFor(pool, weights).paper.id : undefined;
  const officialRank = new Map(official.map((i) => [i.paper.id, i.rank]));
  const shown = applyView(ranked, view);
  const hidden = ranked.length - shown.length;

  const listRef = useRef<HTMLOListElement>(null);
  // Only the reader's own changes animate; a remembered mix or a shared link loads in place.
  useReorderMotion(listRef, shown.map((i) => i.paper.id).join(" "), mixDraft !== null || viewDraft !== null);

  function save(nextMix: Mix, nextView: View) {
    const onOfficial = sameMix(nextMix, officialPoint);
    writeStored(MIX_KEY, onOfficial ? null : formatMix(nextMix));
    writeStored(VIEW_KEY, serializeView(nextView));
    const q = new URLSearchParams(viewParams(nextView));
    if (!onOfficial) q.set("mix", formatMix(nextMix));
    const s = q.toString().replaceAll("%2C", ",");
    window.history.replaceState(null, "", `${window.location.pathname}${s ? `?${s}` : ""}`);
  }

  const commitMix = (m: Mix) => {
    setMixDraft(m);
    save(m, view);
  };
  const commitView = (v: View) => {
    setViewDraft(v);
    save(mix, v);
  };

  return (
    <div className="briefing-layout">
      <div className="briefing-main">
        <MixPad mix={mix} weights={weights} presets={presets} map={map} leaderId={leaderId} first={ranked[0]?.paper.title} onChange={setMixDraft} onCommit={commitMix} />
        <p className="list-status meta" role="status">
          {hidden > 0 && (
            <>
              {`${hidden} of ${ranked.length} hidden by your limits. `}
              <button type="button" className="link-button" onClick={() => commitView(DEFAULT_VIEW)}>
                Show all
              </button>
            </>
          )}
        </p>
        {shown.length > 0 ? (
          <ol className="items" ref={listRef}>
            {shown.map((item) => (
              <li className="item" key={item.paper.id} data-id={item.paper.id}>
                <span className="rank">
                  <span aria-hidden="true">{item.rank}</span>
                  {!isOfficial && <RankMove now={item.rank} was={officialRank.get(item.paper.id)} />}
                </span>
                {cards[item.paper.id]}
              </li>
            ))}
          </ol>
        ) : (
          <div className="notice">
            <h2>Nothing within your limits</h2>
            <p>Every paper this week is harder or has more barriers than your limits allow. Loosen a limit to see more.</p>
          </div>
        )}
      </div>

      <aside className="briefing-side">
        <section className="side-section" aria-labelledby="limits-heading">
          <h2 id="limits-heading" className="label">
            Limits
          </h2>
          <label>
            Hide papers harder than
            <select value={view.maxDifficulty} onChange={(e) => commitView({ ...view, maxDifficulty: Number(e.target.value) })}>
              {LEVELS.map((n) => (
                <option key={n} value={n}>
                  {n === MAX_LEVEL ? "No limit" : `${n} of 5`}
                </option>
              ))}
            </select>
          </label>
          <label>
            Hide papers with barriers above
            <select value={view.maxBarriers} onChange={(e) => commitView({ ...view, maxBarriers: Number(e.target.value) })}>
              {LEVELS.map((n) => (
                <option key={n} value={n}>
                  {n === MAX_LEVEL ? "No limit" : `${n} of 5`}
                </option>
              ))}
            </select>
          </label>
        </section>
        {aside}
        <p className="side-note meta">Your mix and limits stay in this browser. Everyone else sees the official ranking.</p>
      </aside>
    </div>
  );
}

/** How far a paper moved from its official place: "+3", "−2", or "New" if it wasn't in the official list. */
function RankMove({ now, was }: { now: number; was: number | undefined }) {
  if (was === now) return null;
  const [shown, spoken] =
    was === undefined
      ? ["New", "Not in the official list"]
      : was > now
        ? [`+${was - now}`, `Up ${was - now} from the official list`]
        : [`\u2212${now - was}`, `Down ${now - was} from the official list`];
  return (
    <span className="rank-move" data-up={was === undefined || was > now || undefined}>
      <span aria-hidden="true">{shown}</span>
      <span className="visually-hidden">{spoken}</span>
    </span>
  );
}
