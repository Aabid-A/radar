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
  const text = selected.replace(new RegExp(`(?:\\s|${ESCAPED_IN_JSON.source})+`, "g"), " ").trim();
  if (text.length <= MARK_LIMITS.highlightText) return text;
  let cut = MARK_LIMITS.highlightText - 1;
  if (/[\uD800-\uDBFF]/.test(text[cut - 1]!)) cut--;
  return `${text.slice(0, cut).trimEnd()}…`;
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

/** The highlight under a spot on the page, the newest first as it is drawn on top, and which of its lines it is on. */
export function highlightAt(highlights: readonly TextHighlight[], [x, y]: [number, number]): { highlight: TextHighlight; line: number } | undefined {
  for (let i = highlights.length - 1; i >= 0; i--) {
    const line = highlights[i]!.rects.findIndex(([rx, ry, w, h]) => x >= rx && x <= rx + w && y >= ry && y <= ry + h);
    if (line >= 0) return { highlight: highlights[i]!, line };
  }
  return undefined;
}
