"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { MixPad } from "@/app/components/MixPad";
import { readStored, writeStored } from "@/app/components/browser-storage";
import { saveMix } from "@/app/feedback/actions";
import { formatMix, MIX_KEY, mixToWeights, nameMix, parseMix, presetPoints, sameMix, type Mix } from "@/rank/mix";
import { buildMixMap, leaderFor } from "@/rank/mix-map";
import { rerank, type Weights } from "@/rank/rank";
import { applyView, DEFAULT_VIEW, parseStoredView, parseView, serializeView, VIEW_KEY, VIEW_PARAMS, viewParams, type View } from "@/rank/view";
import type { RankedItem } from "@/store/types";
import { briefingScale, limitChoices } from "@/app/briefing/format";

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
  settings,
  live = false,
  personal = false,
  storedMix,
}: {
  official: RankedItem[];
  candidates: RankedItem[];
  defaults: Weights;
  cards: Record<string, ReactNode>;
  /** Display options, shown in the ranking panel. */
  settings: ReactNode;
  /**
   * A top list, ranked from every stored paper: limits fill the list from further down instead
   * of hiding, and each change asks the server to rank the new mix and limits exactly.
   * Without it (a published briefing) the ten stay fixed and limits only hide.
   */
  live?: boolean;
  /** The base order is this reader's own, from the papers they rated (ADR 0006), not the official one. */
  personal?: boolean;
  /**
   * The reader's mix as kept on the server (null: none, the official ranking). Given in personal mode,
   * where every device is the same reader (#94): the mix is saved there instead of in the link and browser.
   */
  storedMix?: Mix | null;
}) {
  const params = useSearchParams();
  const router = useRouter();
  const browserMix = useStored(MIX_KEY);
  const storedView = useStored(VIEW_KEY);
  const presets = useMemo(() => presetPoints(defaults), [defaults]);
  // limits speak the scale of the papers they filter (ADR 0013)
  const limits = useMemo(() => limitChoices(briefingScale([...official, ...candidates])), [official, candidates]);
  const officialPoint = presets[0]!.mix;

  const urlMix = parseMix(params.get("mix"));
  const urlHasView = VIEW_PARAMS.some((k) => params.has(k));
  const [mixDraft, setMixDraft] = useState<Mix | null>(null);
  const [viewDraft, setViewDraft] = useState<View | null>(null);
  const onServer = storedMix !== undefined;
  // A new stored mix (saved here, or on another device and picked up by a refresh) replaces the draft.
  const serverMix = storedMix ? formatMix(storedMix) : null;
  const [seenServerMix, setSeenServerMix] = useState(serverMix);
  if (serverMix !== seenServerMix) {
    setSeenServerMix(serverMix);
    setMixDraft(null);
  }
  const mix =
    mixDraft ??
    (onServer ? (storedMix ?? officialPoint) : params.has("mix") ? (urlMix ?? officialPoint) : (parseMix(browserMix) ?? officialPoint));
  const view = viewDraft ?? (urlHasView ? parseView(params) : parseStoredView(storedView));

  const pool = useMemo(() => [...official, ...candidates], [official, candidates]);
  // The weights at any point, exactly as the list uses them, so map and list always agree.
  const weightsFor = useCallback((m: Mix) => (sameMix(m, officialPoint) ? defaults : mixToWeights(m, defaults)), [officialPoint, defaults]);
  // The map depends only on the frozen papers, so it is worked out once per briefing.
  // A live list ranks only papers within the limits, so its map shows only those too.
  const mapPool = useMemo(() => (live ? applyView(pool, view) : pool), [live, pool, view]);
  const map = useMemo(() => buildMixMap(mapPool, weightsFor), [mapPool, weightsFor]);
  const isOfficial = sameMix(mix, officialPoint);
  const weights = weightsFor(mix);
  const size = official.length;
  // pool is in official order (official, then candidates by rank), so at the official point a
  // live list is the first `size` within the limits
  const ranked = live
    ? isOfficial
      ? applyView(pool, view).slice(0, size).map((i, n) => ({ ...i, rank: n + 1 }))
      : rerank(applyView(pool, view), weights, size)
    : isOfficial
      ? official
      : rerank(pool, weights, size);
  // The highlighted territory is the list's first paper. At the official point that is the
  // official #1, which reader thumbs can lift above the weights-only leader.
  const leaderId = isOfficial || live ? ranked[0]?.paper.id : pool.length > 0 ? leaderFor(pool, weights).paper.id : undefined;
  const officialRank = new Map(official.map((i) => [i.paper.id, i.rank]));
  const shown = live ? ranked : applyView(ranked, view);
  const hidden = ranked.length - shown.length;

  const listRef = useRef<HTMLOListElement>(null);
  // Only the reader's own changes animate; a remembered mix or a shared link loads in place.
  useReorderMotion(listRef, shown.map((i) => i.paper.id).join(" "), mixDraft !== null || viewDraft !== null);

  async function save(nextMix: Mix, nextView: View) {
    const kept = sameMix(nextMix, officialPoint) ? null : formatMix(nextMix);
    writeStored(VIEW_KEY, serializeView(nextView));
    // the server's page re-renders with the new stored mix; any change to the limits follows in the link
    if (onServer) await saveMix(kept);
    else writeStored(MIX_KEY, kept);
    showInLink(nextMix, nextView);
  }

  /** Puts a mix and limits in the link; a live list then re-ranks on the server. */
  function showInLink(nextMix: Mix, nextView: View) {
    const onOfficial = sameMix(nextMix, officialPoint);
    // Keep the page's own params (a top list's "since"); replace only the mix and limits.
    const q = new URLSearchParams(window.location.search);
    for (const k of ["mix", ...VIEW_PARAMS]) q.delete(k);
    for (const [k, v] of viewParams(nextView)) q.set(k, v);
    if (!onOfficial && !onServer) q.set("mix", formatMix(nextMix));
    const s = q.toString().replaceAll("%2C", ",");
    const url = `${window.location.pathname}${s ? `?${s}` : ""}`;
    if (live) router.replace(url, { scroll: false });
    else window.history.replaceState(null, "", url);
  }

  // A live list ranks on the server from the link, so a mix or limits this browser remembers
  // go into the link once, after hydration.
  const synced = useRef(false);
  useEffect(() => {
    if (synced.current) return;
    synced.current = true;
    if (onServer) {
      // A mix this browser kept from before the server kept it (#94) moves to the server once, unless
      // the server already has one. Either way the browser's copy goes.
      const old = parseMix(readStored(MIX_KEY));
      writeStored(MIX_KEY, null);
      if (old && !storedMix) void save(old, view);
    }
    if (!live) return;
    // Only what the link lacks and this browser remembers; the link wins, and storage is left alone.
    // Read storage here: the first render after hydration still sees the server's empty values.
    const rememberedMix = params.has("mix") || onServer ? undefined : parseMix(readStored(MIX_KEY));
    const rememberedView = urlHasView ? undefined : parseStoredView(readStored(VIEW_KEY));
    if (rememberedMix || (rememberedView && viewParams(rememberedView).length > 0)) {
      showInLink(rememberedMix ?? urlMix ?? officialPoint, rememberedView ?? parseView(params));
    }
  });

  const commitMix = (m: Mix) => {
    setMixDraft(m);
    void save(m, view);
  };
  const commitView = (v: View) => {
    setViewDraft(v);
    void save(mix, v);
  };

  const panel = useRef<HTMLDialogElement>(null);
  // a click closes the panel only if it both began and ended on the backdrop, so dragging a text selection out of the panel keeps it open
  const pressedBackdrop = useRef(false);
  const limited = view.maxDifficulty !== DEFAULT_VIEW.maxDifficulty || view.maxBarriers !== DEFAULT_VIEW.maxBarriers;

  return (
    <div className="briefing">
      <div className="toolbar">
        <p className="toolbar-status" role="status">
          {isOfficial ? <strong>{personal ? "Ranked for you, from the papers you rated" : "Official ranking"}</strong> : <><strong>Your ranking</strong> · {nameMix(mix, presets, weights)}</>}
          {hidden > 0 && <> · {hidden} hidden by your limits</>}
        </p>
        <div className="toolbar-actions">
          {(!isOfficial || limited) && (
            <button
              type="button"
              className="link-button"
              onClick={() => {
                setMixDraft(officialPoint);
                setViewDraft(DEFAULT_VIEW);
                void save(officialPoint, DEFAULT_VIEW);
              }}
            >
              Reset
            </button>
          )}
          <button type="button" className="button" aria-haspopup="dialog" onClick={() => panel.current?.showModal()}>
            Change ranking
          </button>
        </div>
      </div>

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
          <p>Every paper {live ? "here" : "this week"} is harder or has more barriers than your limits allow.</p>
          <p>
            <button type="button" className="link-button" onClick={() => commitView(DEFAULT_VIEW)}>
              Show all papers
            </button>
          </p>
        </div>
      )}

      {/* The ranking controls, out of the way until asked for: a drawer on wide screens, a sheet on phones. */}
      <dialog
        ref={panel}
        className="panel"
        aria-labelledby="panel-title"
        onPointerDown={(e) => {
          pressedBackdrop.current = e.target === panel.current;
        }}
        onClick={(e) => {
          if (e.target === panel.current && pressedBackdrop.current) panel.current.close(); // a click on the backdrop
        }}
      >
        <div className="panel-body">
          <div className="panel-head">
            <h2 id="panel-title">Change ranking</h2>
            <button type="button" className="link-button" onClick={() => panel.current?.close()}>
              Done
            </button>
          </div>
          <p className="meta">Drag the point toward what matters to you. The list behind updates as you go.</p>
          <MixPad mix={mix} weights={weights} presets={presets} map={map} leaderId={leaderId} first={ranked[0]?.paper.title} onChange={setMixDraft} onCommit={commitMix} />
          <section className="panel-section" aria-labelledby="limits-heading">
            <h3 id="limits-heading" className="label">
              Limits
            </h3>
            <label>
              Hide papers harder than
              <select value={view.maxDifficulty} onChange={(e) => commitView({ ...view, maxDifficulty: Number(e.target.value) })}>
                {limits.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Hide papers with barriers above
              <select value={view.maxBarriers} onChange={(e) => commitView({ ...view, maxBarriers: Number(e.target.value) })}>
                {limits.map(({ value, label }) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </section>
          <section className="panel-section">{settings}</section>
          <p className="meta">
            {onServer ? "Your mix is the same on every device; limits stay in this browser." : "Your ranking stays in this browser. Everyone else sees the official one."}
          </p>
        </div>
      </dialog>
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
