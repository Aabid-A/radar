import { cutText } from "./cut-text";
import { ESCAPED_IN_JSON, MARK_LIMITS, roundRect, type HighlightColour, type PageRect, type PageSize, type TextHighlight } from "@/pdf/marks";

/** Boxes smaller than this on either side (page units) are a line break or an empty span, not text. */
const MIN_BOX = 0.5;
/**
 * Two boxes on one line join when the gap between them is at most this many times the line's height: the space
 * between words joins, the gap between two columns (two or more letters wide) doesn't.
 */
const JOIN_GAP = 1.2;
/** Two boxes are on one line when they share at least this much of the shorter one's height. */
const SAME_LINE = 0.5;

/**
 * The selected text's boxes on a page (page units) as one rectangle per line: the boxes of words on a line joined,
 * a line split where a column's gap runs through it, and anything off the page cut away. Top to bottom, then left to
 * right.
 */
export function lineRects(boxes: readonly PageRect[], page: PageSize): PageRect[] {
  const lines: { left: number; top: number; right: number; bottom: number }[] = [];
  const clipped = boxes
    .map(([x, y, w, h]) => ({ left: Math.max(0, x), top: Math.max(0, y), right: Math.min(page.width, x + w), bottom: Math.min(page.height, y + h) }))
    .filter((b) => b.right - b.left >= MIN_BOX && b.bottom - b.top >= MIN_BOX)
    .sort((a, b) => a.left - b.left);
  for (const b of clipped) {
    const line = lines.find((l) => {
      const shared = Math.min(l.bottom, b.bottom) - Math.max(l.top, b.top);
      const height = Math.max(l.bottom - l.top, b.bottom - b.top);
      return shared >= SAME_LINE * Math.min(l.bottom - l.top, b.bottom - b.top) && b.left - l.right <= JOIN_GAP * height;
    });
    if (!line) {
      lines.push({ ...b });
      continue;
    }
    line.left = Math.min(line.left, b.left);
    line.top = Math.min(line.top, b.top);
    line.right = Math.max(line.right, b.right);
    line.bottom = Math.max(line.bottom, b.bottom);
  }
  return lines
    .sort((a, b) => a.top - b.top || a.left - b.left)
    .map((l) => roundRect([l.left, l.top, l.right - l.left, l.bottom - l.top]));
}

/**
 * The selected words as a highlight keeps them: every run of spaces, line breaks and control characters made one
 * space, and cut at the limit with an ellipsis, never between the two halves of a character.
 */
export function highlightText(selected: string): string {
  return cutText(selected.replace(new RegExp(`(?:\\s|${ESCAPED_IN_JSON.source})+`, "g"), " ").trim(), MARK_LIMITS.highlightText);
}

const words = new Intl.Segmenter(undefined, { granularity: "word" });

/** The word of `text` that `i` falls inside (strictly: not at its edges), if any. */
function wordAround(text: string, i: number): { start: number; end: number } | undefined {
  for (const s of words.segment(text)) {
    if (s.isWordLike && s.index < i && i < s.index + s.segment.length) return { start: s.index, end: s.index + s.segment.length };
  }
  return undefined;
}

/** A selection's start moved back to the start of the word it falls inside; unchanged between words. */
export const wordStart = (text: string, i: number): number => wordAround(text, i)?.start ?? i;

/** A selection's end moved on to the end of the word it falls inside; unchanged between words. */
export const wordEnd = (text: string, i: number): number => wordAround(text, i)?.end ?? i;

/** Where the word that `text` ends with starts, or `text.length` when it ends between words. */
export function trailingWordStart(text: string): number {
  const last = [...words.segment(text)].at(-1);
  return last?.isWordLike ? last.index : text.length;
}

/** Where the word that `text` starts with ends, or 0 when it starts between words. */
export function leadingWordEnd(text: string): number {
  const first = words.segment(text)[Symbol.iterator]().next().value;
  return first?.isWordLike ? first.segment.length : 0;
}

/** Why a selection can't become a highlight: nothing on the page is selected, or too many lines for one. */
export type NoHighlight = "empty" | "too-many-lines";

/** A highlight of the selected text on one page, or why there is none. */
export function textHighlight(at: { id: string; page: number; colour: HighlightColour; size: PageSize }, boxes: readonly PageRect[], selected: string): TextHighlight | NoHighlight {
  const rects = lineRects(boxes, at.size);
  if (rects.length === 0) return "empty";
  if (rects.length > MARK_LIMITS.highlightRects) return "too-many-lines";
  return { id: at.id, page: at.page, kind: "text-highlight", colour: at.colour, rects, text: highlightText(selected) };
}

/**
 * What the toolbar says about the text tool's selection after it changes. `selection`: the words selected now, as a
 * key (selectionKey), or null; `tooLong`: the key of the selection last found too long for one highlight. The hint
 * that it was too long stays only while that same selection does.
 */
export function selectionAfterChange(selection: string | null, tooLong: string | null): "none" | "selected" | "too-many-lines" {
  if (selection === null) return "none";
  return selection === tooLong ? "too-many-lines" : "selected";
}

/** The highlight under a spot on the page, the newest first, as it is drawn on top. */
export function highlightAt(highlights: readonly TextHighlight[], [x, y]: [number, number]): TextHighlight | undefined {
  return highlights.findLast((h) => h.rects.some(([rx, ry, w, h2]) => x >= rx && x <= rx + w && y >= ry && y <= ry + h2));
}

/**
 * Where a highlight's menu opens, its `top` edge and the middle `x` of the line it hangs from (page units), so it
 * stays on the page, in the part of it on screen below the toolbar, and doesn't cover the highlight: below the lowest
 * line where it fits, otherwise above the highest. When neither fits (a highlight over most of what shows), it opens on
 * the side with more room, kept on the page and below the toolbar. `menu` is the menu's height, its gap from the line
 * and its margin from the edges, and `visible` the part of the page on screen below the toolbar, all in page units;
 * the whole page when not given. The menu is placed, never scrolled to, so the page stays still under a finger.
 */
export function menuSpot(
  highlight: TextHighlight,
  page: PageSize,
  menu: { height: number; gap: number; margin: number; visible?: { top: number; bottom: number } },
): { side: "below" | "above"; x: number; top: number } {
  const lowest = highlight.rects.reduce((a, b) => (b[1] + b[3] > a[1] + a[3] ? b : a));
  const highest = highlight.rects.reduce((a, b) => (b[1] < a[1] ? b : a));
  const below = { side: "below" as const, x: lowest[0] + lowest[2] / 2, top: lowest[1] + lowest[3] + menu.gap };
  const above = { side: "above" as const, x: highest[0] + highest[2] / 2, top: highest[1] - menu.gap - menu.height };
  const visible = menu.visible ?? { top: 0, bottom: page.height };
  // the menu's top: on the page, and on screen below the toolbar
  const onPage = { lo: menu.margin, hi: page.height - menu.margin - menu.height };
  const lo = Math.max(onPage.lo, visible.top + menu.margin);
  const hi = Math.min(onPage.hi, visible.bottom - menu.margin - menu.height);
  const fits = (top: number) => top >= lo && top <= hi;
  if (fits(below.top)) return below;
  if (fits(above.top)) return above;
  const roomBelow = Math.min(page.height, visible.bottom) - below.top;
  const roomAbove = highest[1] - Math.max(0, visible.top);
  const spot = roomBelow >= roomAbove ? below : above;
  // below the toolbar if the page leaves room for that, and on the page always
  const top = Math.max(onPage.lo, Math.min(onPage.hi, Math.max(lo, Math.min(hi, spot.top))));
  return { ...spot, top };
}
