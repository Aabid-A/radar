"use client";

import type { PDFDocumentProxy, RenderTask } from "pdfjs-dist/legacy/build/pdf.mjs";
import { memo, useEffect, useRef, useState, type RefObject, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import {
  isNote,
  isStroke,
  isTextHighlight,
  newMarkId,
  toPagePoint,
  touchesStroke,
  type Mark,
  type Note,
  type PageRect,
  type PageSize,
  type Stroke,
  type StrokeKind,
  type StrokePoint,
  type TextHighlight,
} from "@/pdf/marks";
import { cutText } from "./cut-text";
import { wholeStrokes, type Step } from "./marks-by-page";
import { noteSpot } from "./note-spot";
import { loadPdfJs } from "./pdfjs";
import { detailArea, MAX_CANVAS_PIXELS, needsDetail, renderScale } from "./render-scale";
import { caretAt, snapToWords, TEXT_LAYER_CLASS, type Caret } from "./selection-highlights";
import { roundedRectPath, strokeOutline } from "@/pdf/mark-shapes";
import { passageRects } from "./find-passage";
import { highlightOutline } from "./highlight-outline";
import { prefersStill } from "./motion";
import { HighlightOutline, HighlightShape } from "./HighlightShape";
import { highlightAt } from "./text-highlight";
import { ERASER_RADIUS_PX, hoverPreview, STROKE_SIZE, type Tool } from "./tool";

/**
 * Samples closer than this to the last one (page units, about a tenth of a millimetre) add nothing to the line, so
 * they are left out: a Pencil sends up to 240 a second, and a long stroke would otherwise reach the stored limit fast.
 */
const MIN_POINT_GAP = 0.3;

function addPoint(points: StrokePoint[], p: StrokePoint) {
  const last = points[points.length - 1];
  if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < MIN_POINT_GAP) return;
  points.push(p);
}

/** How long scrolling or a pinch must rest before the sharp part of a zoomed page is drawn again. */
const DETAIL_SETTLE_MS = 150;
/** How far a tap may wander, in CSS pixels, and still place a note or open a highlight. */
const TAP_SLOP_PX = 8;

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
  /** A tap or click with the notes tool, at a spot in page coordinates. */
  onPlaceNote: (page: number, at: [number, number]) => void;
  onOpenNote: (note: Note) => void;
  /** The note open in the editor, when it is on this page: shown as it is being typed, even before it is saved. */
  openNote?: Note;
  /** The note editor, when the open note is on this page. */
  children?: ReactNode;
  /** False while the page is shown at a guessed size: it takes no marks until its real size is known. */
  sizeKnown: boolean;
  /** With the text tool: the Pencil or the mouse has selected words on this page and let go. */
  onSelected: () => void;
  /** A highlight tapped with the text tool, or chosen from the keyboard. */
  onOpenHighlight: (highlight: TextHighlight) => void;
  /** The highlight whose menu is open, when it is on this page. */
  openHighlightId?: string;
  /** The passage the Learn panel points at, when it is on this page: glowed once the page's text is laid out. */
  glow?: { quote: string; key: number };
  /** Told the glow's key once its passage is found and lit on this page. */
  onLit?: (key: number) => void;
};

/**
 * When a finger last went down beside another one, on any page: a still finger lifting after that was part of a tap of
 * several fingers, not a tap on a highlight. Shared by the pages, as the second finger may land on the next one.
 */
let otherFingerAt = -Infinity;

/** Outlines are worked out once per stroke: marks never change, a changed one is a new object. */
const outlines = new WeakMap<Stroke, string>();
const outlineOf = (m: Stroke) => {
  let d = outlines.get(m);
  if (d === undefined) outlines.set(m, (d = strokeOutline(m.kind, m.size, m.points)));
  return d;
};

/**
 * One page of the PDF: the page drawn on a canvas at the screen's own resolution, and the marks on top as SVG in page
 * coordinates, so they stay on the text at any zoom. A Pencil or a mouse draws; a finger is left to scroll and zoom.
 * The canvas is drawn only while the page is near the screen, and let go when it scrolls far away. Zoomed in far, the
 * part on screen gets a second, sharp canvas of its own.
 */
export const PdfPage = memo(function PdfPage({
  doc,
  number,
  size,
  cssWidth,
  density,
  marks,
  tool,
  onCommit,
  onPlaceNote,
  onOpenNote,
  openNote,
  children,
  sizeKnown,
  onSelected,
  onOpenHighlight,
  openHighlightId,
  glow,
  onLit,
}: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const textLayer = useRef<HTMLDivElement>(null);
  const live = useRef<SVGPathElement>(null);
  const [near, setNear] = useState(false);
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([e]) => {
        const isNear = !!e?.isIntersecting;
        setNear(isNear);
        // the canvas is let go when the page is far away (below)
        if (!isNear) setRendered(false);
      },
      { rootMargin: "150% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    if (!near) {
      el.querySelector("canvas.reader-canvas")?.remove();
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
      el.querySelector("canvas.reader-canvas")?.remove();
      el.prepend(canvas);
      setRendered(true);
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, number, size, cssWidth, density, near]);

  // Zoomed in past what one canvas holds, the whole-page canvas is soft. The part of the page on screen is then
  // drawn again at full sharpness on a second canvas, once scrolling or a pinch settles.
  const detailed = near && needsDetail(size, cssWidth, density);
  const [view, setView] = useState(0);
  useEffect(() => {
    if (!detailed) return;
    const column = holder.current?.closest(".reader-column");
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setView((n) => n + 1), DETAIL_SETTLE_MS);
    };
    window.addEventListener("scroll", settle, { passive: true });
    column?.addEventListener("scroll", settle, { passive: true });
    window.visualViewport?.addEventListener("scroll", settle);
    window.visualViewport?.addEventListener("resize", settle);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("scroll", settle);
      column?.removeEventListener("scroll", settle);
      window.visualViewport?.removeEventListener("scroll", settle);
      window.visualViewport?.removeEventListener("resize", settle);
    };
  }, [detailed]);

  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    const drop = () => el.querySelector("canvas.reader-detail")?.remove();
    if (!detailed) return drop();
    // what can be seen: the visual viewport (pinch zoom included), within the reading column's sideways scroll
    const vv = window.visualViewport;
    const screen = vv ? { left: vv.offsetLeft, top: vv.offsetTop, width: vv.width, height: vv.height } : { left: 0, top: 0, width: innerWidth, height: innerHeight };
    const col = el.closest(".reader-column")?.getBoundingClientRect();
    const left = Math.max(screen.left, col?.left ?? -Infinity);
    const right = Math.min(screen.left + screen.width, col?.right ?? Infinity);
    const box = el.getBoundingClientRect();
    const area = detailArea({ left: box.left, top: box.top, width: box.width, height: box.height }, { left, top: screen.top, width: right - left, height: screen.height }, density);
    if (!area) return drop();
    let task: RenderTask | undefined;
    let cancelled = false;
    void doc.getPage(number).then(async (page) => {
      if (cancelled) return;
      // full sharpness, unless even the visible part alone would be over the cap
      const sharp = Math.min(density, Math.sqrt(MAX_CANVAS_PIXELS / (area.width * area.height)));
      const viewport = page.getViewport({ scale: (cssWidth / size.width) * sharp });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(area.width * sharp);
      canvas.height = Math.ceil(area.height * sharp);
      canvas.className = "reader-detail";
      Object.assign(canvas.style, { left: `${area.left}px`, top: `${area.top}px`, width: `${area.width}px`, height: `${area.height}px` });
      task = page.render({ canvas, viewport, transform: [1, 0, 0, 1, -area.left * sharp, -area.top * sharp] });
      try {
        await task.promise;
      } catch {
        return; // cancelled by a newer render
      }
      if (cancelled) return;
      drop();
      el.insertBefore(canvas, el.querySelector("svg"));
    });
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, number, size, cssWidth, density, detailed, view]);

  // The page's text, for selecting: PDF.js lays each run of text over the drawn page, invisible, in page units that
  // the layer scales with the page (--total-scale-factor below), so a zoom doesn't lay it out again. Laid out once the
  // page is drawn, so the first page shows as fast as before, and only while the page is near the screen.
  const textReady = near && rendered;
  // how many times the text layer has been laid out: a glow waiting for the page's text looks again each time
  const [laidOut, setLaidOut] = useState(0);
  useEffect(() => {
    const el = textLayer.current;
    if (!el || !textReady) return;
    let cancelled = false;
    let layer: { cancel: () => void } | undefined;
    void Promise.all([doc.getPage(number), loadPdfJs()])
      .then(async ([page, lib]) => {
        if (cancelled) return;
        const text = new lib.TextLayer({ textContentSource: page.streamTextContent(), container: el, viewport: page.getViewport({ scale: 1 }) });
        layer = text;
        await text.render();
        if (!cancelled) setLaidOut((n) => n + 1);
      })
      .catch(() => {
        // cancelled, or a page with no readable text: it can still be drawn on
      });
    return () => {
      cancelled = true;
      layer?.cancel();
      el.replaceChildren();
    };
  }, [doc, number, textReady]);

  const lit = useGlow(glow, laidOut, size, holder, textLayer);
  const litKey = lit?.key;
  useEffect(() => {
    if (litKey !== undefined) onLit?.(litKey);
  }, [litKey, onLit]);

  // the stroke being drawn: points kept outside React, the path updated once a frame
  const drawing = useRef<{ pointerId: number; points: StrokePoint[]; erased: Stroke[]; frame: number } | null>(null);

  // A tap with the notes tool: where it went down. A finger that scrolls or pinches is cancelled, so never places one;
  // a second finger down before the first lifts makes it no tap at all, even when neither moves far.
  const noteTap = useRef<{ pointerId: number; x: number; y: number; others: boolean } | null>(null);

  const pointOf = (e: { clientX: number; clientY: number }, svg: SVGSVGElement) => toPagePoint({ x: e.clientX, y: e.clientY }, svg.getBoundingClientRect(), size);

  function erase(at: [number, number], svg: SVGSVGElement) {
    const d = drawing.current;
    if (!d) return;
    const radius = (ERASER_RADIUS_PX * size.width) / svg.getBoundingClientRect().width;
    const touched = marks.filter(isStroke).filter((m) => !d.erased.includes(m) && touchesStroke(m, at, radius));
    // a long stroke is stored in pieces: touching one erases the whole stroke
    for (const m of wholeStrokes(marks, touched)) {
      if (d.erased.includes(m)) continue;
      d.erased.push(m);
      svg.querySelector(`[data-mark="${m.id}"]`)?.setAttribute("visibility", "hidden");
    }
  }

  function onPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    if (tool.kind === "note") {
      // A finger, the Pencil or the mouse places a note: placing isn't drawing, and a tap doesn't stop a scroll.
      // (The Pencil's touches are stopped in PdfReader, so it gives no click: the tap is read from the pointer.)
      if (noteTap.current) noteTap.current.others = true;
      else if ((e.pointerType !== "mouse" || e.button === 0) && sizeKnown) noteTap.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, others: false };
      return;
    }
    // with the text tool, the text layer above takes the pointer (onTextPointerDown)
    if (tool.kind === "text") return;
    // a finger scrolls and zooms; only a pen or the main mouse button marks
    if (e.pointerType === "touch" || (e.pointerType === "mouse" && e.button !== 0) || drawing.current || !sizeKnown) return;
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
      else addPoint(d.points, [at[0], at[1], e.pointerType === "pen" ? Math.max(0.05, s.pressure) : 0.5]);
    }
    if (tool.kind !== "eraser" && !d.frame) {
      d.frame = requestAnimationFrame(() => {
        d.frame = 0;
        live.current?.setAttribute("d", strokeOutline(tool.kind as StrokeKind, STROKE_SIZE[tool.kind as StrokeKind], d.points, false));
      });
    }
  }

  function onPointerEnd(e: ReactPointerEvent<SVGSVGElement>, keep: boolean) {
    const tap = noteTap.current;
    if (tap?.pointerId === e.pointerId) {
      noteTap.current = null;
      if (keep && !tap.others && tool.kind === "note" && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) <= TAP_SLOP_PX) onPlaceNote(number, pointOf(e, e.currentTarget));
      return;
    }
    const d = drawing.current;
    if (!d || d.pointerId !== e.pointerId) return;
    drawing.current = null;
    cancelAnimationFrame(d.frame);
    live.current?.setAttribute("d", "");
    for (const m of d.erased) e.currentTarget.querySelector(`[data-mark="${m.id}"]`)?.removeAttribute("visibility");
    if (!keep) return;
    if (tool.kind === "eraser") {
      onCommit({ added: [], removed: d.erased });
    } else if ((tool.kind === "pen" || tool.kind === "highlighter") && d.points.length > 0) {
      const mark: Mark = { id: newMarkId(), page: number, kind: tool.kind, colour: tool.colour, size: STROKE_SIZE[tool.kind], points: d.points };
      onCommit({ added: [mark], removed: [] });
    }
  }

  // Where a hovering Pencil will land (iPads that sense it above the screen send its moves with no button pressed).
  // Moved outside React, as the stroke is; hidden as the Pencil touches down or leaves, and over a note or a menu.
  const preview = useRef<HTMLDivElement>(null);
  const shape = hoverPreview(tool, cssWidth / size.width);

  function onHover(e: ReactPointerEvent<HTMLDivElement>) {
    const el = preview.current;
    if (!el) return;
    if (e.pointerType !== "pen" || e.buttons !== 0 || !sizeKnown || (e.target as Element).closest?.(NO_PREVIEW)) return hidePreview();
    const box = e.currentTarget.getBoundingClientRect();
    el.style.transform = `translate(${e.clientX - box.left}px, ${e.clientY - box.top}px) translate(-50%, -50%)`;
    el.dataset.on = "";
  }

  function hidePreview() {
    if (preview.current) delete preview.current.dataset.on;
  }

  const textHighlights = marks.filter(isTextHighlight);
  const openHighlight = openHighlightId ? textHighlights.find((h) => h.id === openHighlightId) : undefined;

  // With the text tool, the Pencil and the mouse select words by dragging across them (the Pencil's touches are
  // stopped in PdfReader, so it neither scrolls nor starts the system's selection). A finger is left to the system:
  // it scrolls, and a long press selects. A tap with any of them on a highlight opens its menu.
  const selecting = useRef<{ pointerId: number; x: number; y: number; at: number; touch: boolean; moved: boolean; anchor: Caret | null } | null>(null);

  function onTextPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    // a second finger: the tap is one of several fingers (an undo, PdfReader), so the first opens no highlight
    if (e.pointerType === "touch" && !e.isPrimary) return void (otherFingerAt = e.timeStamp);
    if (tool.kind !== "text" || !sizeKnown || selecting.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    const touch = e.pointerType === "touch";
    if (!touch) {
      e.preventDefault(); // no selection of the browser's own: this one keeps to the words
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // a pointer the browser no longer tracks
      }
      document.getSelection()?.removeAllRanges();
      // a selection this drag makes is highlighted as it ends: the toolbar doesn't ask for a colour meanwhile
      e.currentTarget.dataset.selecting = "";
    }
    selecting.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, touch, moved: false, anchor: touch ? null : caretAt(e.clientX, e.clientY, e.currentTarget) };
  }

  function onTextPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const s = selecting.current;
    if (!s || s.pointerId !== e.pointerId) return;
    if (Math.hypot(e.clientX - s.x, e.clientY - s.y) > TAP_SLOP_PX) s.moved = true;
    if (s.touch || !s.moved) return;
    // between words or off the page, the selection stays where it last reached
    const focus = caretAt(e.clientX, e.clientY, e.currentTarget);
    if (!focus) return;
    s.anchor ??= focus;
    document.getSelection()?.setBaseAndExtent(s.anchor.node, s.anchor.offset, focus.node, focus.offset);
  }

  function onTextPointerEnd(e: ReactPointerEvent<HTMLDivElement>, keep: boolean) {
    const s = selecting.current;
    if (!s || s.pointerId !== e.pointerId) return;
    selecting.current = null;
    if (!keep) {
      delete e.currentTarget.dataset.selecting;
      if (!s.touch) document.getSelection()?.removeAllRanges();
      return;
    }
    if (s.moved) {
      if (!s.touch) snapToWords(e.currentTarget);
      delete e.currentTarget.dataset.selecting;
      if (!s.touch) onSelected();
      return;
    }
    delete e.currentTarget.dataset.selecting;
    // a tap: a finger's long press that selected words is no tap, nor one finger of several
    if (s.touch && (!document.getSelection()?.isCollapsed || otherFingerAt >= s.at)) return;
    const box = e.currentTarget.getBoundingClientRect();
    const hit = highlightAt(textHighlights, toPagePoint({ x: e.clientX, y: e.clientY }, box, size));
    if (hit) onOpenHighlight(hit);
  }

  const strokes = marks.filter(isStroke);
  const highlights = strokes.filter((m) => m.kind === "highlighter");
  const ink = strokes.filter((m) => m.kind === "pen");
  const notes = [...marks.filter(isNote).filter((n) => n.id !== openNote?.id), ...(openNote ? [openNote] : [])];
  const liveKind = tool.kind === "pen" || tool.kind === "highlighter" ? tool : undefined;
  return (
    <div
      ref={holder}
      className="reader-page"
      data-page={number}
      data-rendered={rendered}
      data-tool={sizeKnown ? tool.kind : undefined}
      style={{ width: cssWidth, height: (cssWidth * size.height) / size.width }}
      onPointerMove={onHover}
      onPointerDown={hidePreview}
      onPointerLeave={hidePreview}
      onPointerCancel={hidePreview}
    >
      <svg
        className="reader-marks"
        data-tool={sizeKnown ? tool.kind : undefined}
        viewBox={`0 0 ${size.width} ${size.height}`}
        role="img"
        aria-label={pageLabel(number, strokes.length, textHighlights.length, notes.length)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => onPointerEnd(e, true)}
        onPointerCancel={(e) => onPointerEnd(e, false)}
        // with the notes tool, the press that places a note mustn't take the focus from its text box
        onMouseDown={(e) => tool.kind === "note" && e.preventDefault()}
      >
        {/* highlights under the ink, as a marker sits under handwriting */}
        <g className="reader-highlights">
          {textHighlights.map((m) => (
            <HighlightShape key={m.id} highlight={m} />
          ))}
          {highlights.map((m) => (
            <path key={m.id} data-mark={m.id} d={outlineOf(m)} className={`mark-${m.colour}`} />
          ))}
        </g>
        <g>
          {ink.map((m) => (
            <path key={m.id} data-mark={m.id} d={outlineOf(m)} className={`mark-${m.colour}`} />
          ))}
        </g>
        {openHighlight && <HighlightOutline highlight={openHighlight} />}
        <path ref={live} className={liveKind ? `mark-${liveKind.colour} reader-live-${liveKind.kind}` : undefined} />
      </svg>
      {lit && <PassageGlow key={lit.key} rects={lit.rects} size={size} />}
      <div
        ref={textLayer}
        className={TEXT_LAYER_CLASS}
        style={{ "--total-scale-factor": cssWidth / size.width } as CSSProperties}
        onPointerDown={onTextPointerDown}
        onPointerMove={onTextPointerMove}
        onPointerUp={(e) => onTextPointerEnd(e, true)}
        onPointerCancel={(e) => onTextPointerEnd(e, false)}
      />
      <div
        ref={preview}
        className="pencil-preview"
        data-shape={shape.shape}
        data-see-through={shape.seeThrough || undefined}
        style={
          {
            width: shape.width,
            height: shape.height,
            "--preview-colour": shape.colour === "note" ? "var(--note-marker)" : shape.colour && `var(--mark-${shape.colour})`,
          } as CSSProperties
        }
        aria-hidden="true"
      />
      {textHighlights.length > 0 && (
        <div className="reader-highlight-targets">
          {textHighlights.map((h) => (
            <HighlightTarget key={h.id} highlight={h} size={size} open={h.id === openHighlightId} onOpen={onOpenHighlight} />
          ))}
        </div>
      )}
      {notes.length > 0 && (
        <div className="reader-notes">
          {notes.map((n) => (
            <NoteMarker key={n.id} note={n} size={size} open={n.id === openNote?.id} onOpen={onOpenNote} />
          ))}
        </div>
      )}
      {children}
    </div>
  );
});

/**
 * The lines of the passage the Learn panel points at, found in the page's text layer once it is laid out (a frame
 * later, so its boxes are measured where they stand). Undefined while the text isn't there, or doesn't hold the quote:
 * then the page alone is shown. Kept in page units, so a zoom or the page's text going away leaves it in place.
 */
function useGlow(
  glow: { quote: string; key: number } | undefined,
  laidOut: number,
  size: PageSize,
  holder: RefObject<HTMLDivElement | null>,
  textLayer: RefObject<HTMLDivElement | null>,
): { key: number; rects: PageRect[] } | undefined {
  const [found, setFound] = useState<{ key: number; rects: PageRect[] }>();
  useEffect(() => {
    if (!glow || laidOut === 0 || found?.key === glow.key) return;
    const frame = requestAnimationFrame(() => {
      const layer = textLayer.current;
      const el = holder.current;
      const rects = layer && el ? passageRects(layer, el, size, glow.quote) : undefined;
      if (rects) setFound({ key: glow.key, rects });
    });
    return () => cancelAnimationFrame(frame);
  }, [glow, laidOut, size, holder, textLayer, found?.key]);
  return glow && found?.key === glow.key ? found : undefined;
}

/**
 * The glow on a passage the Learn panel points at: its lines lit in amber, bright at first and then settling to a soft
 * tint, and brought to the middle of the screen. Not a mark: never saved, exported or undone, and it takes no pointer,
 * so the Pencil draws through it.
 */
function PassageGlow({ rects, size }: { rects: PageRect[]; size: PageSize }) {
  const anchor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    anchor.current?.scrollIntoView({ block: "center", inline: "nearest", behavior: prefersStill() ? "instant" : "smooth" });
  }, []);
  const top = Math.min(...rects.map((r) => r[1]));
  const bottom = Math.max(...rects.map((r) => r[1] + r[3]));
  const left = Math.min(...rects.map((r) => r[0]));
  const right = Math.max(...rects.map((r) => r[0] + r[2]));
  return (
    <>
      <svg className="reader-glow" viewBox={`0 0 ${size.width} ${size.height}`} aria-hidden="true" focusable="false">
        <path className="reader-glow-fill" d={rects.map(roundedRectPath).join("")} />
        <path className="reader-glow-edge" d={highlightOutline(rects)} />
      </svg>
      <div
        ref={anchor}
        className="reader-glow-anchor"
        style={{
          left: `${(100 * left) / size.width}%`,
          top: `${(100 * top) / size.height}%`,
          width: `${(100 * (right - left)) / size.width}%`,
          height: `${(100 * (bottom - top)) / size.height}%`,
        }}
      />
    </>
  );
}

/** Where the hover preview doesn't show: over what a tap opens or types in, which isn't a mark on the page. */
const NO_PREVIEW = ".note-marker, .note-editor, .highlight-menu";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function pageLabel(page: number, strokes: number, highlights: number, notes: number): string {
  const parts = [strokes > 0 && plural(strokes, "mark"), highlights > 0 && plural(highlights, "highlight"), notes > 0 && plural(notes, "note")].filter(Boolean);
  return [`Page ${page}`, ...parts].join(", ");
}

/** How much of a note's text its marker names, for a screen reader and the mouse's tooltip. */
const MARKER_PREVIEW = 80;

/**
 * A note's marker: a small tab like a pin's flag, its square corner on the note's spot and the rest leaning toward the
 * middle of the page, so it covers little next to the spot and never leaves the page. The same size on screen at any
 * zoom. Its button is a full tap target around the tab, so a finger, the Pencil or the mouse opens it.
 */
function NoteMarker({ note, size, open, onOpen }: { note: Note; size: PageSize; open: boolean; onOpen: (note: Note) => void }) {
  const text = note.text.trim().replace(/\s+/g, " ");
  const preview = cutText(text, MARKER_PREVIEW);
  const spot = noteSpot(note, size);
  return (
    <button
      type="button"
      className="note-marker"
      data-note-id={note.id}
      aria-expanded={open}
      aria-label={preview ? `Note: ${preview}` : "New note"}
      title={preview || undefined}
      data-side={spot.side}
      data-vertical={spot.vertical}
      style={spot.style}
      onClick={() => onOpen(note)}
      // the click opens the note and focuses its text: the press mustn't take the focus (and the iPad's keyboard) away
      onMouseDown={(e) => e.preventDefault()}
    >
      <span className="note-marker-tab" aria-hidden="true">
        <svg viewBox="0 0 16 16" focusable="false">
          <path d="M4 5.5h8M4 8h8M4 10.5h5" />
        </svg>
      </span>
    </button>
  );
}

/**
 * A highlight's way in from the keyboard: a button over its first line, seen only when it has the focus (a ring round
 * the line). A tap opens a highlight by where it lands (PdfPage), so these take no pointer.
 */
function HighlightTarget({ highlight, size, open, onOpen }: { highlight: TextHighlight; size: PageSize; open: boolean; onOpen: (h: TextHighlight) => void }) {
  const [x, y, w, h] = highlight.rects[0]!;
  const words = cutText(highlight.text, MARKER_PREVIEW);
  return (
    <button
      type="button"
      className="highlight-target"
      data-highlight-id={highlight.id}
      aria-expanded={open}
      aria-label={words ? `Highlight: ${words}` : "Highlight"}
      style={{ left: `${(100 * x) / size.width}%`, top: `${(100 * y) / size.height}%`, width: `${(100 * w) / size.width}%`, height: `${(100 * h) / size.height}%` }}
      onClick={() => onOpen(highlight)}
    />
  );
}
