"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MixPad } from "@/app/components/MixPad";
import { readStored, writeStored } from "@/app/components/browser-storage";
import { saveMix } from "@/app/feedback/actions";
import { formatMix, MIX_KEY, mixToWeights, parseMix, presetPoints, sameMix, type Mix } from "@/rank/mix";
import { buildMixMap, leaderFor } from "@/rank/mix-map";
import type { Weights } from "@/rank/rank";
import type { Item } from "@/store/types";

/**
 * "Tune ranking": a disclosure holding the mix pad and mix map. The mix is kept on the server for the
 * reader, the same on every device (#94). Letting go of the point stores the new mix, and the server ranks
 * the list again from its first page.
 *
 * During a search it names no first paper: the list goes closest match first, and the mix only orders papers
 * that match equally, so "Ranked first here", and the map's names of who ranks first where, would name papers
 * the search may not even hold. The map keeps its regions, tones and point, as on the top list.
 */
export function TuneRanking({
  pool,
  defaults,
  storedMix,
  firstId,
  first,
  searching = false,
}: {
  /** The papers whose territories the map draws: the list's top and the top at points across the pad. */
  pool: Item[];
  defaults: Weights;
  /** The reader's stored mix, which the list was ranked for; null for the official ranking. */
  storedMix: Mix | null;
  /** The list's first paper, as the server ranked it for the stored mix. */
  firstId: string | undefined;
  first: string | undefined;
  /** The list is a search's results. */
  searching?: boolean;
}) {
  const router = useRouter();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const presets = useMemo(() => presetPoints(defaults), [defaults]);
  const officialPoint = presets[0]!.mix;
  const rankedMix = storedMix ?? officialPoint;
  // a point being dragged, for the stored mix it started from: a new stored mix (saved here, or on another
  // device and picked up by a refresh) replaces it
  const base = formatMix(rankedMix);
  const [drag, setDrag] = useState<{ mix: Mix; base: string } | null>(null);
  const mix = drag && drag.base === base ? drag.mix : rankedMix;
  const setDraft = (m: Mix) => setDrag({ mix: m, base });

  const weightsFor = useCallback((m: Mix) => (sameMix(m, officialPoint) ? defaults : mixToWeights(m, defaults)), [officialPoint, defaults]);
  const map = useMemo(() => buildMixMap(pool, weightsFor), [pool, weightsFor]);
  const weights = weightsFor(mix);
  // At the mix the list was ranked for, its own first paper (thumbs and personal ranking included); elsewhere the map's leader.
  // During a search the list's first paper is the closest match, not the map's, so the map's own leader is lit.
  const leader = (sameMix(mix, rankedMix) && !searching) || pool.length === 0 ? undefined : leaderFor(pool, weights);
  const leaderId = leader ? leader.paper.id : firstId;
  const leaderTitle = searching ? undefined : leader ? leader.paper.title : first;

  /** Stores a mix; the server ranks the list again, which starts again from its first page. */
  const keepMix = useCallback(
    async (next: Mix) => {
      await saveMix(sameMix(next, officialPoint) ? null : formatMix(next));
      const q = new URLSearchParams(window.location.search);
      q.delete("mix");
      q.delete("limit");
      const s = q.toString();
      router.replace(`${window.location.pathname}${s ? `?${s}` : ""}`, { scroll: false });
    },
    [officialPoint, router],
  );

  const commit = (next: Mix) => {
    setDraft(next);
    void keepMix(next);
  };

  // A mix this browser kept from before the server kept it moves to the server once, unless the server
  // already has one. Either way the browser's copy goes.
  const synced = useRef(false);
  useEffect(() => {
    if (synced.current) return;
    synced.current = true;
    const remembered = parseMix(readStored(MIX_KEY));
    writeStored(MIX_KEY, null);
    if (remembered && !storedMix && !sameMix(remembered, officialPoint)) void keepMix(remembered);
  });

  return (
    <>
      <button type="button" className="chip tune-toggle" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
        <svg className="tune-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" />
          <circle cx="16" cy="6" r="2" />
          <circle cx="10" cy="12" r="2" />
          <circle cx="18" cy="18" r="2" />
        </svg>
        Tune ranking
      </button>
      <section id={panelId} className="tune-panel" aria-label="Tune ranking" hidden={!open}>
        <p className="meta">Drag the point toward what matters to you. The list follows when you let go.</p>
        <MixPad mix={mix} weights={weights} presets={presets} map={map} leaderId={leaderId} first={leaderTitle} places={!searching} onChange={setDraft} onCommit={commit} />
        {searching && <p className="meta">In a search, the closest matches come first; your mix only orders papers that match equally.</p>}
        <p className="meta">Your mix is the same on every device. Your Saves and Not for me also shape the order.</p>
      </section>
    </>
  );
}
