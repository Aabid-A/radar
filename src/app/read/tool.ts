import type { HighlightColour, MarkColour, StrokeKind } from "@/pdf/marks";

/**
 * What a pointer does on the page: draw with one of the strokes, erase whole strokes, pin a note to a spot, or
 * highlight text: select words, and tap a highlight to change its colour or remove it.
 */
export type Tool = { kind: StrokeKind; colour: MarkColour } | { kind: "eraser" } | { kind: "note" } | { kind: "text"; colour: HighlightColour };

/** Stroke widths at full pressure, in page units (a letter page is 612 wide). */
export const STROKE_SIZE: Record<StrokeKind, number> = { pen: 2.6, highlighter: 14 };

/** The eraser's reach, in CSS pixels on screen, whatever the zoom. */
export const ERASER_RADIUS_PX = 10;

/** The smallest a preview is drawn, in CSS pixels, so the pen's fine tip still shows when zoomed out. */
const MIN_PREVIEW_PX = 4;
/** A note's spot: a small dot where its marker's corner will sit. */
const NOTE_PREVIEW_PX = 6;
/** The text tool's caret: a line of text's height in page units, and its width in CSS pixels. */
const CARET_HEIGHT = 11;
const CARET_WIDTH_PX = 2;

/**
 * Where a hovering Pencil will land, drawn under its tip: `dot` (filled, the mark's own colour and size), `ring` (the
 * eraser's reach), or `caret` (the text tool, a line's height). Sizes in CSS pixels; `colour` names a `--mark-*`
 * colour, or "note" for a note's amber.
 */
export type HoverPreview = { shape: "dot" | "ring" | "caret"; width: number; height: number; colour?: MarkColour | "note"; seeThrough?: boolean };

/** The preview for `tool` on a page drawn at `scale` CSS pixels per page unit. */
export function hoverPreview(tool: Tool, scale: number): HoverPreview {
  switch (tool.kind) {
    case "pen":
    case "highlighter": {
      const d = Math.max(MIN_PREVIEW_PX, STROKE_SIZE[tool.kind] * scale);
      return { shape: "dot", width: d, height: d, colour: tool.colour, seeThrough: tool.kind === "highlighter" };
    }
    case "eraser":
      return { shape: "ring", width: 2 * ERASER_RADIUS_PX, height: 2 * ERASER_RADIUS_PX };
    case "note":
      return { shape: "dot", width: NOTE_PREVIEW_PX, height: NOTE_PREVIEW_PX, colour: "note" };
    case "text":
      return { shape: "caret", width: CARET_WIDTH_PX, height: Math.max(MIN_PREVIEW_PX, CARET_HEIGHT * scale), colour: tool.colour, seeThrough: false };
  }
}
