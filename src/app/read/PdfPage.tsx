"use client";

import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist/legacy/build/pdf.mjs";
import { memo, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { newMarkId, toPagePoint, touchesStroke, type Mark, type MarkColour, type PageSize, type StrokeKind, type StrokePoint } from "@/pdf/marks";
import type { Step } from "./marks-by-page";
import { renderScale } from "./render-scale";
import { strokeOutline } from "./stroke-outline";

/** What a pointer does on the page: draw with one of the strokes, or erase whole marks. */
export type Tool = { kind: StrokeKind; colour: MarkColour } | { kind: "eraser" };

/** Stroke widths at full pressure, in page units (a letter page is 612 wide). */
export const STROKE_SIZE: Record<StrokeKind, number> = { pen: 2.6, highlighter: 14 };
/** The eraser's reach, in CSS pixels on screen, whatever the zoom. */
const ERASER_RADIUS_PX = 10;

type Props = {
  doc: PDFDocumentProxy;
  number: number;
  size: PageSize;
  /** The page's width on screen, in CSS pixels. */
  cssWidth: number;
  /** Screen pixels per CSS pixel, the pinch zoom included. */
  density: number;
  marks: readonly Mark[];
  tool: Tool;
  onCommit: (step: Step) => void;
};

/** Outlines are worked out once per mark: marks never change, a changed one is a new object. */
const outlines = new WeakMap<Mark, string>();
const outlineOf = (m: Mark) => {
  let d = outlines.get(m);
  if (d === undefined) outlines.set(m, (d = strokeOutline(m.kind, m.size, m.points)));
  return d;
};

/**
 * One page of the PDF: the page drawn on a canvas at the screen's own resolution, and the marks on top as SVG in page
 * coordinates, so they stay on the text at any zoom. A Pencil or a mouse draws; a finger is left to scroll and zoom.
 * The canvas is drawn only while the page is near the screen, and let go when it scrolls far away.
 */
export const PdfPage = memo(function PdfPage({ doc, number, size, cssWidth, density, marks, tool, onCommit }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const live = useRef<SVGPathElement>(null);
  const [near, setNear] = useState(false);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setNear(!!e?.isIntersecting), { rootMargin: "150% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    if (!near) {
      el.querySelector("canvas")?.remove();
      setRendered(false);
      return;
    }
    let task: RenderTask | undefined;
    let cancelled = false;
    // drawn on a new canvas and swapped in when done, so a zoom never shows a blank page
    void doc.getPage(number).then(async (page) => {
      if (cancelled) return;
      const viewport = page.getViewport({ scale: renderScale(size, cssWidth, density) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.className = "reader-canvas";
      task = page.render({ canvas, viewport });
      try {
        await task.promise;
      } catch {
        return; // cancelled by a newer render
      }
      if (cancelled) return;
      el.querySelector("canvas")?.remove();
      el.prepend(canvas);
      setRendered(true);
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, number, size, cssWidth, density, near]);

  // the stroke being drawn: points kept outside React, the path updated once a frame
  const drawing = useRef<{ pointerId: number; points: StrokePoint[]; erased: Mark[]; frame: number } | null>(null);

  const pointOf = (e: { clientX: number; clientY: number }, svg: SVGSVGElement) => toPagePoint({ x: e.clientX, y: e.clientY }, svg.getBoundingClientRect(), size);

  function erase(at: [number, number], svg: SVGSVGElement) {
    const d = drawing.current;
    if (!d) return;
    const radius = (ERASER_RADIUS_PX * size.width) / svg.getBoundingClientRect().width;
    for (const m of marks) {
      if (d.erased.includes(m) || !touchesStroke(m, at, radius)) continue;
      d.erased.push(m);
      svg.querySelector(`[data-mark="${m.id}"]`)?.setAttribute("visibility", "hidden");
    }
  }

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    // a finger scrolls and zooms; only a pen or the main mouse button marks
    if (e.pointerType === "touch" || (e.pointerType === "mouse" && e.button !== 0) || drawing.current) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // a pointer the browser no longer tracks: the stroke still draws while it stays on the page
    }
    drawing.current = { pointerId: e.pointerId, points: [], erased: [], frame: 0 };
    onPointerMove(e);
  }

  function onPointerMove(e: ReactPointerEvent<SVGSVGElement>) {
    const d = drawing.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const svg = e.currentTarget;
    // a Pencil reports far more samples than frames: take them all for a smooth line
    const samples = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const s of samples.length > 0 ? samples : [e.nativeEvent]) {
      const at = pointOf(s, svg);
      if (tool.kind === "eraser") erase(at, svg);
      else d.points.push([at[0], at[1], e.pointerType === "pen" ? Math.max(0.05, s.pressure) : 0.5]);
    }
    if (tool.kind !== "eraser" && !d.frame) {
      d.frame = requestAnimationFrame(() => {
        d.frame = 0;
        live.current?.setAttribute("d", strokeOutline(tool.kind as StrokeKind, STROKE_SIZE[tool.kind as StrokeKind], d.points, false));
      });
    }
  }

  function onPointerEnd(e: ReactPointerEvent<SVGSVGElement>, keep: boolean) {
    const d = drawing.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drawing.current = null;
    cancelAnimationFrame(d.frame);
    live.current?.setAttribute("d", "");
    for (const m of d.erased) e.currentTarget.querySelector(`[data-mark="${m.id}"]`)?.removeAttribute("visibility");
    if (!keep) return;
    if (tool.kind === "eraser") {
      onCommit({ added: [], removed: d.erased });
    } else if (d.points.length > 0) {
      const mark: Mark = { id: newMarkId(), page: number, kind: tool.kind, colour: tool.colour, size: STROKE_SIZE[tool.kind], points: d.points };
      onCommit({ added: [mark], removed: [] });
    }
  }

  const highlights = marks.filter((m) => m.kind === "highlighter");
  const ink = marks.filter((m) => m.kind === "pen");
  const liveKind = tool.kind === "eraser" ? undefined : tool;
  return (
    <div
      ref={holder}
      className="reader-page"
      data-page={number}
      data-rendered={rendered}
      style={{ width: cssWidth, height: (cssWidth * size.height) / size.width }}
    >
      <svg
        className="reader-marks"
        data-tool={tool.kind}
        viewBox={`0 0 ${size.width} ${size.height}`}
        role="img"
        aria-label={`Page ${number}${marks.length > 0 ? `, ${marks.length} ${marks.length === 1 ? "mark" : "marks"}` : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => onPointerEnd(e, true)}
        onPointerCancel={(e) => onPointerEnd(e, false)}
      >
        {/* highlights under the ink, as a marker sits under handwriting */}
        <g className="reader-highlights">
          {highlights.map((m) => (
            <path key={m.id} data-mark={m.id} d={outlineOf(m)} className={`mark-${m.colour}`} />
          ))}
        </g>
        <g>
          {ink.map((m) => (
            <path key={m.id} data-mark={m.id} d={outlineOf(m)} className={`mark-${m.colour}`} />
          ))}
        </g>
        <path ref={live} className={liveKind ? `mark-${liveKind.colour} reader-live-${liveKind.kind}` : undefined} />
      </svg>
    </div>
  );
});
