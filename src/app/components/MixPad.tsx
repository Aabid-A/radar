"use client";

import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { MIX_AXES, nameMix, sameMix, snapMix, weightShares, type Mix, type PresetPoint } from "@/rank/mix";
import type { MixMap } from "@/rank/mix-map";
import type { Weights } from "@/rank/rank";

const STEP = 3;
const BIG_STEP = 10;
/** Rulers along the map's edges: a tick every tenth, a longer one at the middle. */
const TICKS = [10, 20, 30, 40, 50, 60, 70, 80, 90];
/** Tick lengths in pad units: short, and long at the middle. */
const tick = (t: number): number => (t === 50 ? 2.4 : 1.2);
/** Each fill row is drawn this much taller than its cell, so no seam shows between rows at any scale. */
const SEAM = 0.05;
const pct = (v: number): string => `${v}%`;

/** How far (in % of the map) a territory's name keeps from a starting point's mark. */
const MARK_CLEARANCE = 9;

/**
 * Where a territory's name sits: at its territory, kept inside the map, and if that covers a starting point's mark,
 * at the nearest height just above or below a mark that covers none.
 */
export function placeAt(t: { x: number; y: number }, marks: readonly Mix[]): { x: number; y: number } {
  const x = Math.min(80, Math.max(20, t.x));
  const y = Math.min(90, Math.max(10, t.y));
  const clear = (at: number) => marks.every((m) => Math.abs(m.x - x) >= MARK_CLEARANCE * 2 || Math.abs(m.y - at) >= MARK_CLEARANCE);
  const near = marks.filter((m) => Math.abs(m.x - x) < MARK_CLEARANCE * 2).flatMap((m) => [m.y - MARK_CLEARANCE, m.y + MARK_CLEARANCE]);
  const best = [y, ...near].filter((at) => at >= 10 && at <= 90 && clear(at)).sort((a, b) => Math.abs(a - y) - Math.abs(b - y))[0];
  return { x, y: best ?? y };
}

const placeStyle = (t: { x: number; y: number }, marks: readonly Mix[]) => {
  const at = placeAt(t, marks);
  return { left: pct(at.x), top: pct(at.y) };
};

/**
 * The mix map: the pad is split into territories, one per paper that ranks first there.
 * Drag the point (or use the arrow keys) and all four weights change together; the region
 * the point is in lights up. `onChange` fires while moving; `onCommit` once the reader lets go.
 */
export function MixPad({
  mix,
  weights,
  presets,
  map,
  leaderId,
  first,
  places = true,
  onChange,
  onCommit,
}: {
  mix: Mix;
  /** The weights the list is ranked by at this point, for the readout. */
  weights: Weights;
  presets: PresetPoint[];
  map: MixMap;
  /** The paper whose territory the point is in: it is highlighted. */
  leaderId: string | undefined;
  /** The title of the list's first paper, named under the map. */
  first: string | undefined;
  /** Name each territory's paper; off during a search, whose list the map doesn't show. Regions and tones stay. */
  places?: boolean;
  onChange: (mix: Mix) => void;
  onCommit: (mix: Mix) => void;
}) {
  const mapRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  // The point glides between places only once the reader has moved it, so a remembered
  // mix appears in place on load instead of sliding in from the official point.
  const [moved, setMoved] = useState(false);
  const dragStart = useRef(mix);
  const describedBy = useId();
  const points = presets.map((p) => p.mix);
  const shares = weightShares(weights);
  const name = nameMix(mix, presets, weights);

  function at(e: PointerEvent<HTMLDivElement>): Mix {
    const r = mapRef.current!.getBoundingClientRect();
    return snapMix({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 }, points);
  }

  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    setMoved(true);
    dragStart.current = mix;
    onChange(at(e));
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    if (dragging) onChange(at(e));
  }

  function up(e: PointerEvent<HTMLDivElement>) {
    if (!dragging) return;
    setDragging(false);
    onCommit(at(e));
  }

  /** The system took the pointer away (a scroll, a gesture): put the point back. */
  function cancel() {
    if (!dragging) return;
    setDragging(false);
    onChange(dragStart.current);
  }

  function key(e: KeyboardEvent<HTMLButtonElement>) {
    const step = e.shiftKey ? BIG_STEP : STEP;
    const d = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[e.key];
    if (!d) return;
    e.preventDefault();
    setMoved(true);
    // Keys move freely (no snapping), so every point can be reached.
    const next = { x: Math.min(100, Math.max(0, mix.x + d[0])), y: Math.min(100, Math.max(0, mix.y + d[1])) };
    onCommit(next);
  }

  return (
    <section className="mix" aria-label="Your mix">
      <figure className="mix-map-wrap">
        <p className="mix-corners" aria-hidden="true">
          <span>
            Opportunity <span className="mix-corner-pct">{shares.opportunity}%</span>
          </span>
          <span>
            Commercial <span className="mix-corner-pct">{shares.commercial}%</span>
          </span>
        </p>
        <div
          ref={mapRef}
          className="mix-map"
          data-dragging={dragging}
          data-moved={moved}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={cancel}
        >
          <svg className="mix-map-art" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {map.runs.map((r) => (
              <rect key={`${r.x},${r.y}`} x={r.x} y={r.y} width={r.w} height={r.h + SEAM} data-tone={map.tones[r.id]} data-here={r.id === leaderId || undefined} />
            ))}
            <path className="mix-borders" d={map.borders} />
            {TICKS.map((t) => (
              <g key={t} className="mix-ticks">
                <line x1={t} y1={0} x2={t} y2={tick(t)} />
                <line x1={t} y1={100} x2={t} y2={100 - tick(t)} />
                <line x1={0} y1={t} x2={tick(t)} y2={t} />
                <line x1={100} y1={t} x2={100 - tick(t)} y2={t} />
              </g>
            ))}
            <line className="mix-cross" x1={0} y1={mix.y} x2={100} y2={mix.y} />
            <line className="mix-cross" x1={mix.x} y1={0} x2={mix.x} y2={100} />
          </svg>
          {(places ? map.territories : []).map((t) => (
            <span
              key={t.id}
              className="mix-place"
              data-here={t.id === leaderId || undefined}
              style={placeStyle(t, points)}
              aria-hidden="true"
            >
              {t.title}
            </span>
          ))}
          {presets.map((p) => (
            <span key={p.id} className="mix-mark" style={{ left: pct(p.mix.x), top: pct(p.mix.y) }} aria-hidden="true" />
          ))}
          <button
            type="button"
            className="mix-handle"
            style={{ left: pct(mix.x), top: pct(mix.y) }}
            aria-label={`${name}: ${MIX_AXES.map((a) => `${a.label} ${shares[a.key]}%`).join(", ")}${first ? `. Ranked first: ${first}` : ""}`}
            aria-describedby={describedBy}
            onKeyDown={key}
          />
        </div>
        <p className="mix-corners" aria-hidden="true">
          <span>
            Easy to build <span className="mix-corner-pct">{shares.ease}%</span>
          </span>
          <span>
            Low barriers <span className="mix-corner-pct">{shares.lowBarriers}%</span>
          </span>
        </p>
        {first && (
          <figcaption className="mix-caption">
            Ranked first here: <strong>{first}</strong>
          </figcaption>
        )}
        <p id={describedBy} className="visually-hidden">
          Each shaded region is where one paper ranks first. Drag on the map, or use the arrow keys (Shift for bigger steps), to choose what matters. Corners give one attribute; between them, a blend.
        </p>
      </figure>

      <div className="mix-readout">
        <h2 className="mix-name" aria-live="polite">
          {name}
        </h2>
        <div className="mix-split" aria-hidden="true">
          {MIX_AXES.map((a) => (
            <span key={a.key} data-axis={a.key} style={{ width: pct(shares[a.key]) }} />
          ))}
        </div>
        <ul className="mix-shares">
          {MIX_AXES.map((a) => (
            <li key={a.key} data-axis={a.key}>
              <span className="mix-share-pct">{shares[a.key]}%</span>
              <span className="mix-share-label">{a.label}</span>
            </li>
          ))}
        </ul>
        <div className="mix-presets" role="group" aria-label="Starting points">
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={sameMix(p.mix, mix)}
              onClick={() => {
                setMoved(true);
                onCommit(p.mix);
              }}
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
