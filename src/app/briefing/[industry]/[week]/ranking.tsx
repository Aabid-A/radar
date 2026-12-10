"use client";

import { useState, useSyncExternalStore, type ReactNode } from "react";
import { rerank, type Weights } from "@/rank/rank";
import { parseWeights, sameWeights, WEIGHTS_KEY, WEIGHT_MAX, WEIGHT_MIN } from "@/rank/weights";
import type { RankedItem } from "@/store/types";
import { BriefingView } from "./view-controls";

const AXES = [
  ["opportunity", "Opportunity"],
  ["commercial", "Commercial potential"],
  ["difficulty", "Difficulty"],
  ["barriers", "Barriers"],
] as const;

const CHANGED = "radar:weights";
function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/**
 * The official top 10, or the reader's own top 10 from the briefing's frozen candidates.
 * Cards are rendered on the server and passed in by paper id; this only orders them, then
 * hands the list to the reader's sort and filters, where "Rank" means this order.
 */
export function Ranking({
  official,
  candidates,
  defaults,
  cards,
}: {
  official: RankedItem[];
  candidates: RankedItem[];
  defaults: Weights;
  cards: Record<string, ReactNode>;
}) {
  const [open, setOpen] = useState(false);
  // The raw stored string is the snapshot (a stable primitive); the server and first client render see null.
  const raw = useSyncExternalStore(subscribe, () => window.localStorage.getItem(WEIGHTS_KEY), () => null);
  const weights = parseWeights(raw) ?? defaults;

  const custom = !sameWeights(weights, defaults);
  const shown = custom ? rerank([...official, ...candidates], weights, official.length) : official;

  function save(next: Weights) {
    if (sameWeights(next, defaults)) window.localStorage.removeItem(WEIGHTS_KEY);
    else window.localStorage.setItem(WEIGHTS_KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(CHANGED));
  }

  const change = (key: keyof Weights, value: number) => save({ ...weights, [key]: value });
  const reset = () => save(defaults);

  return (
    <>
      <section className="weights" aria-label="Your ranking">
        <p className="label" aria-live="polite">
          {custom ? "Your ranking" : "Official ranking"}
        </p>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          Set your own weights
        </button>
        {open && (
          <div className="weights-panel">
            <p className="meta">
              Higher counts for a paper, negative counts against.
              {candidates.length === 0 && " This briefing has no extra candidates, so your weights reorder its top items only."}
            </p>
            {AXES.map(([key, name]) => (
              <label key={key}>
                <span>{name}</span>
                <input
                  type="range"
                  min={WEIGHT_MIN}
                  max={WEIGHT_MAX}
                  step={1}
                  value={weights[key]}
                  onChange={(e) => change(key, Number(e.target.value))}
                />
                <output>{weights[key]}</output>
              </label>
            ))}
          </div>
        )}
        {custom && (
          <button type="button" onClick={reset}>
            Back to the official ranking
          </button>
        )}
      </section>
      <BriefingView
        cards={shown.map((i, n) => ({
          id: i.paper.id,
          rank: n + 1,
          judged: i.judged,
          node: (
            <li className="item" key={i.paper.id}>
              <span className="rank" aria-hidden="true">{n + 1}</span>
              {cards[i.paper.id]}
            </li>
          ),
        }))}
      />
    </>
  );
}
