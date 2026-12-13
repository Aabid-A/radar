import { newMarkId, type HighlightColour, type PageRect, type PageSize, type TextHighlight } from "@/pdf/marks";
import { leadingWordEnd, textHighlight, trailingWordStart, wordEnd, wordStart, type NoHighlight } from "./text-highlight";

/** The class of a page's text layer: PDF.js's text, invisible, laid over the drawn page so it can be selected. */
export const TEXT_LAYER_CLASS = "reader-text";

/** A spot in the text: a text node and an offset in it. */
export type Caret = { node: Node; offset: number };

/**
 * The spot in a page's text under a point on screen, or null when the point is between words or off the text. Only a
 * spot inside `layer` counts, so a drag that leaves the page keeps the selection where it last was on it.
 */
export function caretAt(x: number, y: number, layer: Element): Caret | null {
  const doc = document as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  let caret: Caret | null = null;
  if (doc.caretPositionFromPoint) {
    const p = doc.caretPositionFromPoint(x, y);
    caret = p && { node: p.offsetNode, offset: p.offset };
  } else if (doc.caretRangeFromPoint) {
    const r = doc.caretRangeFromPoint(x, y);
    caret = r && { node: r.startContainer, offset: r.startOffset };
  }
  return caret && caret.node.nodeType === Node.TEXT_NODE && layer.contains(caret.node) ? caret : null;
}

/** The text node before or after `node` in the layer. */
function neighbour(layer: Element, node: Text, step: -1 | 1): Text | undefined {
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  walker.currentNode = node;
  return ((step < 0 ? walker.previousNode() : walker.nextNode()) as Text | null) ?? undefined;
}

/**
 * Whether two runs of text are parts of one word: they touch with no space between, side by side on one line (PDF.js
 * may split a word where the PDF moves the pen, as it does for kerning).
 */
function joined(before: Text, after: Text): boolean {
  if (!/[\p{L}\p{N}]$/u.test(before.data) || !/^[\p{L}\p{N}]/u.test(after.data)) return false;
  const a = before.parentElement?.getBoundingClientRect();
  const b = after.parentElement?.getBoundingClientRect();
  if (!a || !b) return false;
  const height = Math.max(a.height, b.height);
  return Math.abs(a.top - b.top) < height / 2 && b.left - a.right < height / 4 && b.left - a.right > -height / 2;
}

/**
 * Widens the selection on a page to whole words, as the Pencil or the mouse let go: its start back to the start of
 * the word it is in, its end on to that word's end, also across two runs of text that make one word. A finger's
 * selection already keeps to words (the iPad's handles do).
 */
export function snapToWords(layer: Element): void {
  const sel = document.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
  const range = sel.getRangeAt(0);
  let start: Caret = { node: range.startContainer, offset: range.startOffset };
  let end: Caret = { node: range.endContainer, offset: range.endOffset };
  if (start.node instanceof Text) {
    const node = start.node;
    start = { node, offset: wordStart(node.data, start.offset) };
    const before = start.offset === 0 ? neighbour(layer, node, -1) : undefined;
    if (before && joined(before, node)) start = { node: before, offset: trailingWordStart(before.data) };
  }
  if (end.node instanceof Text) {
    const node = end.node;
    end = { node, offset: wordEnd(node.data, end.offset) };
    const after = end.offset === node.data.length ? neighbour(layer, node, 1) : undefined;
    if (after && joined(node, after)) end = { node: after, offset: leadingWordEnd(after.data) };
  }
  sel.setBaseAndExtent(start.node, start.offset, end.node, end.offset);
}

/** The selection, when it is text in the reader's pages. */
export function selectedText(): Range | undefined {
  const sel = document.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return undefined;
  const range = sel.getRangeAt(0);
  const start = range.startContainer.parentElement?.closest(`.${TEXT_LAYER_CLASS}`);
  const end = range.endContainer.parentElement?.closest(`.${TEXT_LAYER_CLASS}`);
  return start || end ? range : undefined;
}

/** A selection's ends, as a key: two equal keys are the same selection. Each text node is told apart by a number. */
const nodeIds = new WeakMap<Node, number>();
let lastNodeId = 0;
export function selectionKey(range: Range): string {
  const id = (n: Node) => {
    if (!nodeIds.has(n)) nodeIds.set(n, ++lastNodeId);
    return nodeIds.get(n);
  };
  return `${id(range.startContainer)}:${range.startOffset}-${id(range.endContainer)}:${range.endOffset}`;
}

/**
 * The words in a range as they read: the text of each text node in it, and a line break for each line's end (PDF.js
 * ends a line with <br>, which a range's own text leaves out, joining the last word of a line to the first of the next).
 */
function rangeText(range: Range): string {
  const root = range.commonAncestorContainer;
  if (root.nodeType === Node.TEXT_NODE) return (root.textContent ?? "").slice(range.startOffset, range.endOffset);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let text = "";
  for (let n: Node | null = walker.currentNode; n; n = walker.nextNode()) {
    if (!range.intersectsNode(n)) continue;
    if (n.nodeType === Node.ELEMENT_NODE) {
      if ((n as Element).tagName === "BR") text += "\n";
      continue;
    }
    const value = n.textContent ?? "";
    const from = n === range.startContainer ? range.startOffset : 0;
    const to = n === range.endContainer ? range.endOffset : value.length;
    text += value.slice(from, to);
  }
  return text;
}

/**
 * The selected text as highlights, one per page it runs over, in page coordinates; or why there are none. A page
 * whose real size isn't known yet takes none (`sizeOf` gives undefined), as it takes no other mark.
 */
export function highlightsOfSelection(range: Range, colour: HighlightColour, sizeOf: (page: number) => PageSize | undefined): TextHighlight[] | NoHighlight {
  const made: TextHighlight[] = [];
  for (const layer of document.querySelectorAll(`.${TEXT_LAYER_CLASS}`)) {
    if (!range.intersectsNode(layer)) continue;
    const holder = layer.closest<HTMLElement>(".reader-page");
    const page = Number(holder?.dataset.page);
    const size = sizeOf(page);
    if (!holder || !size) continue;
    // the part of the selection on this page
    const part = document.createRange();
    part.selectNodeContents(layer);
    if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset);
    if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset);
    const box = holder.getBoundingClientRect();
    const boxes = [...part.getClientRects()].map((r): PageRect => [
      ((r.left - box.left) / box.width) * size.width,
      ((r.top - box.top) / box.height) * size.height,
      (r.width / box.width) * size.width,
      (r.height / box.height) * size.height,
    ]);
    const h = textHighlight({ id: newMarkId(), page, colour, size }, boxes, rangeText(part));
    if (h === "too-many-lines") return h;
    if (h !== "empty") made.push(h);
  }
  return made.length > 0 ? made : "empty";
}
