import { roundedRectPath } from "@/pdf/mark-shapes";
import { highlightOutline } from "./highlight-outline";
import type { TextHighlight } from "@/pdf/marks";

/**
 * A text highlight on the page: its lines as rounded rectangles, drawn by the same function as the export
 * (roundedRectPath), so the two look alike.
 */
export function HighlightShape({ highlight }: { highlight: TextHighlight }) {
  return (
    <g data-mark={highlight.id} className={`mark-${highlight.colour}`}>
      {highlight.rects.map((r, i) => (
        <path key={i} d={roundedRectPath(r)} />
      ))}
    </g>
  );
}

/** The open highlight's edge, while its menu shows: one outline round the whole highlight, not a box per line. */
export function HighlightOutline({ highlight }: { highlight: TextHighlight }) {
  return <path className="reader-highlight-outline" data-outline={highlight.id} d={highlightOutline(highlight.rects)} />;
}
