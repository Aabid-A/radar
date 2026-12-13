import type { CSSProperties } from "react";
import type { Note, PageSize } from "@/pdf/marks";

/**
 * Where a note sits on its page, for its marker and its editor: the spot as a share of the page (`--note-x`,
 * `--note-y`), and which way the marker's tab points from it. The tab grows from the spot toward the middle of the
 * page, so it never leaves the page and the spot is always its pointed corner.
 */
export function noteSpot(note: Note, size: PageSize): { style: CSSProperties; side: "left" | "right"; vertical: "up" | "down" } {
  const x = note.x / size.width;
  const y = note.y / size.height;
  return {
    style: { "--note-x": `${x * 100}%`, "--note-y": `${y * 100}%` } as CSSProperties,
    side: x > 0.5 ? "left" : "right",
    // up, as a pin's flag, unless the spot is so near the top that the tab would leave the page
    vertical: y < TOP_BAND ? "down" : "up",
  };
}

/** The top of the page where a tab points down instead: about the tab's height at the smallest page shown. */
const TOP_BAND = 0.05;
