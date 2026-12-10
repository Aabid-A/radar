"use client";

import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { describeMix, MIX_AXES, sameMix, snapMix, weightShares, type Mix, type PresetPoint } from "@/rank/mix";
import type { Weights } from "@/rank/rank";

const STEP = 3;
const BIG_STEP = 10;
/** Percent of the pad kept clear at each edge, so the handle never hangs off it. */
const INSET = 7;

const toPad = (v: number): string => `${INSET + (v * (100 - 2 * INSET)) / 100}%`;
const fromPad = (fraction: number): number => ((fraction * 100 - INSET) / (100 - 2 * INSET)) * 100;

/**
 * One control for the whole mix: drag the handle (or use the arrow keys) and the four
 * weights change together. `onChange` fires while moving; `onCommit` once the reader lets go.
 */
export function MixPad({
  mix,
  weights,
  presets,
  onChange,
  onCommit,
}: {
  mix: Mix;
  /** The weights the list is ranked by at this point, for the readout. */
  weights: Weights;
  presets: PresetPoint[];
  onChange: (mix: Mix) => void;
  onCommit: (mix: Mix) => void;
}) {
  const padRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  // The handle glides between points only once the reader has moved it, so a remembered
  // mix appears in place on load instead of sliding in from the official point.
  const [moved, setMoved] = useState(false);
  const dragStart = useRef(mix);
  const describedBy = useId();
  const points = presets.map((p) => p.mix);
  const shares = weightShares(weights);
  const active = presets.find((p) => sameMix(p.mix, mix));
  const name = active ? `${active.name} mix` : describeMix(shares);

  function at(e: PointerEvent<HTMLDivElement>): Mix {
    const r = padRef.current!.getBoundingClientRect();
    return snapMix({ x: fromPad((e.clientX - r.left) / r.width), y: fromPad((e.clientY - r.top) / r.height) }, points);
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
      <div className="mix-pad-wrap">
        <p className="mix-corners" aria-hidden="true">
          <span>More opportunity</span>
          <span>More commercial</span>
        </p>
        <div
          ref={padRef}
          className="mix-pad"
          data-dragging={dragging}
          data-moved={moved}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={cancel}
        >
          {presets.map((p) => (
            <span key={p.id} className="mix-mark" style={{ left: toPad(p.mix.x), top: toPad(p.mix.y) }} aria-hidden="true" />
          ))}
          <button
            type="button"
            className="mix-handle"
            style={{ left: toPad(mix.x), top: toPad(mix.y) }}
            aria-label={`${name}: ${MIX_AXES.map((a) => `${a.label} ${shares[a.key]}%`).join(", ")}`}
            aria-describedby={describedBy}
            onKeyDown={key}
          />
        </div>
        <p className="mix-corners" aria-hidden="true">
          <span>Easy to build</span>
          <span>Fewer barriers</span>
        </p>
        <p id={describedBy} className="visually-hidden">
          Drag on the pad, or use the arrow keys (Shift for bigger steps), to choose what matters. Corners give one attribute; between them, a blend.
        </p>
      </div>

      <div className="mix-readout">
        <p className="label" aria-live="polite">{name}</p>
        <ul className="mix-bars">
          {MIX_AXES.map((a) => (
            <li key={a.key} data-axis={a.key}>
              <span>{a.label}</span>
              <span className="mix-bar" aria-hidden="true">
                <span style={{ width: `${shares[a.key]}%` }} />
              </span>
              <span className="mix-pct">{shares[a.key]}%</span>
            </li>
          ))}
        </ul>
        <div className="mix-presets" role="group" aria-label="Starting points">
          {presets.map((p) => (
            <button key={p.id} type="button" aria-pressed={active?.id === p.id} onClick={() => {
                setMoved(true);
                onCommit(p.mix);
              }}>
              {p.name}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
