"use client";

import { useEffect, useState, type ReactNode } from "react";
import { applyView, DEFAULT_VIEW, hasQuery, MAX_LEVEL, parseStoredView, parseView, serializeView, SORTS, viewToQuery, type Sort, type View } from "@/rank/view";
import type { RankedItem } from "@/store/types";

const STORAGE_KEY = "radar:briefing-view";

const SORT_LABELS: Record<Sort, string> = {
  rank: "Rank",
  opportunity: "Opportunity",
  commercial: "Commercial potential",
  difficulty: "Build difficulty (easiest first)",
  barriers: "Barriers (fewest first)",
};

export type Card = { id: string; rank: number; judged: RankedItem["judged"]; node: ReactNode };

const LEVELS = Array.from({ length: MAX_LEVEL }, (_, n) => n + 1);

/** A reader's sort and filters over a published briefing. Remembered in this browser, mirrored in the URL. */
export function BriefingView({ cards }: { cards: Card[] }) {
  const [view, setView] = useState<View>(DEFAULT_VIEW);

  // The URL wins (a shared link); otherwise the reader's remembered choice.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(STORAGE_KEY);
    } catch {}
    const next = hasQuery(params) ? parseView(params) : parseStoredView(stored);
    const t = setTimeout(() => setView(next), 0); // after hydration, so the server markup matches
    return () => clearTimeout(t);
  }, []);

  function change(next: View) {
    setView(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, serializeView(next));
    } catch {}
    const q = viewToQuery(next);
    window.history.replaceState(null, "", `${window.location.pathname}${q ? `?${q}` : ""}`);
  }

  const shown = applyView(cards, view);
  const hidden = cards.length - shown.length;

  return (
    <>
      <form className="view-controls" aria-label="Sort and filter" onSubmit={(e) => e.preventDefault()}>
        <label>
          <span className="label">Sort by</span>
          <select value={view.sort} onChange={(e) => change({ ...view, sort: e.target.value as Sort })}>
            {SORTS.map((s) => (
              <option key={s} value={s}>{SORT_LABELS[s]}</option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">Difficulty up to</span>
          <select value={view.maxDifficulty} onChange={(e) => change({ ...view, maxDifficulty: Number(e.target.value) })}>
            {LEVELS.map((n) => (
              <option key={n} value={n}>{n === MAX_LEVEL ? "Any" : n}</option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">Barriers up to</span>
          <select value={view.maxBarriers} onChange={(e) => change({ ...view, maxBarriers: Number(e.target.value) })}>
            {LEVELS.map((n) => (
              <option key={n} value={n}>{n === MAX_LEVEL ? "Any" : n}</option>
            ))}
          </select>
        </label>
      </form>
      <p className="meta" role="status">
        {hidden > 0 ? `${hidden} of ${cards.length} hidden by your filters. ` : ""}
        {hidden > 0 && <button type="button" className="link-button" onClick={() => change({ ...view, maxDifficulty: MAX_LEVEL, maxBarriers: MAX_LEVEL })}>Show all</button>}
      </p>
      {shown.length > 0 ? (
        <ol className="items">{shown.map((c) => c.node)}</ol>
      ) : (
        <div className="notice">
          <h2>Nothing matches</h2>
          <p>Every item is above your difficulty or barriers limit. Raise a limit to see more.</p>
        </div>
      )}
    </>
  );
}
