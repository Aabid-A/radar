"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { MixPad } from "@/app/components/MixPad";
import { readStored, writeStored } from "@/app/components/browser-storage";
import { formatMix, MIX_KEY, mixToWeights, parseMix, presetPoints, sameMix, type Mix } from "@/rank/mix";
import { buildMixMap, leaderFor } from "@/rank/mix-map";
import type { Weights } from "@/rank/rank";
import type { Item } from "@/store/types";

/**
 * "Tune ranking": a disclosure holding the mix pad and mix map. The mix is kept as the top lists keep it,
 * in the link (`mix`) and in this browser: the link wins, and a mix only this browser remembers goes into
 * the link once after loading. Letting go of the point puts the new mix in the link, and the server ranks
 * the list again.
 */
export function TuneRanking({
  pool,
  defaults,
  firstId,
  first,
}: {
  /** The papers whose territories the map draws: the list's top and the top at points across the pad. */
  pool: Item[];
  defaults: Weights;
  /** The list's first paper, as the server ranked it for the mix in the link. */
  firstId: string | undefined;
  first: string | undefined;
}) {
  const params = useSearchParams();
  const router = useRouter();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const presets = useMemo(() => presetPoints(defaults), [defaults]);
  const officialPoint = presets[0]!.mix;
  const urlMix = parseMix(params.get("mix")) ?? officialPoint;
  // a point being dragged, for the link it was dragged on: a new link (a commit, back, a filter) brings its own mix
  const linkMix = params.get("mix");
  const [drag, setDrag] = useState<{ mix: Mix; link: string | null } | null>(null);
  const mix = drag && drag.link === linkMix ? drag.mix : urlMix;
  const setDraft = (m: Mix) => setDrag({ mix: m, link: linkMix });

  const weightsFor = useCallback((m: Mix) => (sameMix(m, officialPoint) ? defaults : mixToWeights(m, defaults)), [officialPoint, defaults]);
  const map = useMemo(() => buildMixMap(pool, weightsFor), [pool, weightsFor]);
  const weights = weightsFor(mix);
  // At the mix the list was ranked for, its own first paper (thumbs and personal ranking included); elsewhere the map's leader.
  const leader = sameMix(mix, urlMix) || pool.length === 0 ? undefined : leaderFor(pool, weights);
  const leaderId = leader ? leader.paper.id : firstId;
  const leaderTitle = leader ? leader.paper.title : first;

  /** Puts a mix in the link, keeping the filters; the list starts again from its first page. */
  const showInLink = useCallback(
    (next: Mix) => {
      const q = new URLSearchParams(window.location.search);
      q.delete("mix");
      q.delete("limit");
      if (!sameMix(next, officialPoint)) q.set("mix", formatMix(next));
      const s = q.toString().replaceAll("%2C", ",");
      router.replace(`${window.location.pathname}${s ? `?${s}` : ""}`, { scroll: false });
    },
    [officialPoint, router],
  );

  const commit = (next: Mix) => {
    setDraft(next);
    writeStored(MIX_KEY, sameMix(next, officialPoint) ? null : formatMix(next));
    showInLink(next);
  };

  // A mix this browser remembers goes into the link once, when the link has none.
  const synced = useRef(false);
  useEffect(() => {
    if (synced.current) return;
    synced.current = true;
    if (params.has("mix")) return;
    const remembered = parseMix(readStored(MIX_KEY));
    if (remembered && !sameMix(remembered, officialPoint)) showInLink(remembered);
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
        <MixPad mix={mix} weights={weights} presets={presets} map={map} leaderId={leaderId} first={leaderTitle} onChange={setDraft} onCommit={commit} />
        <p className="meta">Your mix stays in this link and in this browser. Your Saves and Not for me also shape the order.</p>
      </section>
    </>
  );
}
