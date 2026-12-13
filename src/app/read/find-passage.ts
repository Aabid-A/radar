import { quoteSpan } from "@/learn/quotes";
import type { PageRect, PageSize } from "@/pdf/marks";
import { lineRects } from "./text-highlight";

/** A spot in a page's runs of text: which run, and how far into it. */
export type RunPoint = { run: number; offset: number };

/**
 * Where a quote stands in a page's runs of text (PDF.js's text layer, run by run, in reading order), or undefined when
 * the runs don't hold it. Matched as the breakdown's quotes were checked (quoteSpan): case, spacing, punctuation and a
 * word split at a line's end don't count, so a quote matches across runs and lines. `end` is just past the last
 * character.
 */
export function passageIn(runs: readonly string[], quote: string): { start: RunPoint; end: RunPoint } | undefined {
  const span = quoteSpan(runs.join(""), quote);
  if (!span) return undefined;
  const pointAt = (i: number, isEnd: boolean): RunPoint => {
    let base = 0;
    for (const [run, text] of runs.entries()) {
      // an end that falls exactly where a run ends stays in that run, so the passage takes nothing of the next
      if (isEnd ? i <= base + text.length : i < base + text.length) return { run, offset: i - base };
      base += text.length;
    }
    return { run: runs.length - 1, offset: runs.at(-1)?.length ?? 0 };
  };
  return { start: pointAt(span.from, false), end: pointAt(span.to, true) };
}

/**
 * The lines of a quoted passage on a page, in page units, for the glow: the passage found in the page's text layer
 * (`layer`, laid out over `holder`) and its boxes joined into one rectangle per line. Undefined when the text layer
 * doesn't hold the quote.
 */
export function passageRects(layer: Element, holder: Element, size: PageSize, quote: string): PageRect[] | undefined {
  const nodes: Text[] = [];
  const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  const found = passageIn(
    nodes.map((n) => n.data),
    quote,
  );
  if (!found) return undefined;
  const range = document.createRange();
  range.setStart(nodes[found.start.run]!, found.start.offset);
  range.setEnd(nodes[found.end.run]!, found.end.offset);
  const box = holder.getBoundingClientRect();
  if (box.width === 0 || box.height === 0) return undefined;
  const boxes = [...range.getClientRects()].map((r): PageRect => [
    ((r.left - box.left) / box.width) * size.width,
    ((r.top - box.top) / box.height) * size.height,
    (r.width / box.width) * size.width,
    (r.height / box.height) * size.height,
  ]);
  const lines = lineRects(boxes, size);
  return lines.length > 0 ? lines : undefined;
}
