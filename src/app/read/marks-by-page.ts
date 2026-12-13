import { isStroke, roundPoint, type Mark, type MarksChange, type Stroke } from "@/pdf/marks";

/** The marks grouped by page. Unchanged pages keep their array, so only the pages that changed draw again. */
export type MarksByPage = ReadonlyMap<number, readonly Mark[]>;

export function groupByPage(marks: readonly Mark[]): MarksByPage {
  const pages = new Map<number, Mark[]>();
  for (const m of marks) pages.set(m.page, [...(pages.get(m.page) ?? []), m]);
  return pages;
}

/** Adds marks (an id already there is replaced), keeping each page in id order: the order the marks were made. */
export function withMarks(pages: MarksByPage, marks: readonly Mark[]): MarksByPage {
  if (marks.length === 0) return pages;
  const next = new Map(pages);
  for (const m of marks) {
    const kept = (next.get(m.page) ?? []).filter((x) => x.id !== m.id);
    next.set(m.page, [...kept, m].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)));
  }
  return next;
}

export function withoutMarks(pages: MarksByPage, marks: readonly Mark[]): MarksByPage {
  if (marks.length === 0) return pages;
  const next = new Map(pages);
  for (const m of marks) next.set(m.page, (next.get(m.page) ?? []).filter((x) => x.id !== m.id));
  return next;
}

/** One step the reader can undo: the marks it added and the ones it removed. */
export type Step = { added: Mark[]; removed: Mark[] };

/** The step that undoes `step`. */
export const reverse = (step: Step): Step => ({ added: step.removed, removed: step.added });

/** Applies a step to the pages. */
export const applyStep = (pages: MarksByPage, step: Step): MarksByPage => withMarks(withoutMarks(pages, step.removed), step.added);

/**
 * The marks to show when the server's marks arrive (a refresh brought another device's): the server's, with this
 * device's changes that haven't been confirmed yet replayed on top, oldest first, so neither side's marks are hidden.
 */
export function storedWithUnsaved(stored: readonly Mark[], unsaved: readonly MarksChange[]): MarksByPage {
  let pages = groupByPage(stored);
  for (const change of unsaved) {
    const ids = new Set(change.remove);
    const removed = [...pages.values()].flat().filter((m) => ids.has(m.id));
    pages = withMarks(withoutMarks(pages, removed), change.add);
  }
  return pages;
}

/**
 * The most points kept in one stored piece of a stroke. A rounded point is at most 28 bytes of JSON
 * ("[-12345.67,-12345.67,0.123],"), so a full piece is under 57 KB: within the server's limit (MARK_LIMITS.points)
 * and within the 60 KB a page sends with keepalive as it closes (KEEPALIVE_BYTES in marks-saver.ts).
 */
export const STROKE_PIECE_POINTS = 2000;

/**
 * A long stroke as pieces the server takes, each starting where the one before ended, so they draw as one line. The
 * first keeps the stroke's id; the others add "-001", "-002"..., which sort after it.
 */
export function strokePieces(mark: Stroke, max = STROKE_PIECE_POINTS): Stroke[] {
  if (mark.points.length <= max) return [mark];
  const pieces: Stroke[] = [];
  for (let start = 0, k = 0; start < mark.points.length - 1; start += max - 1, k++) {
    pieces.push({ ...mark, id: k === 0 ? mark.id : `${mark.id}-${String(k).padStart(3, "0")}`, points: mark.points.slice(start, start + max) });
  }
  return pieces;
}

/**
 * A step as it is saved: points rounded as the server keeps them, and every long stroke in pieces, so all of it is
 * saved; undo then takes back every piece. Notes go as they are.
 */
export const storableStep = (step: Step): Step => ({
  added: step.added.flatMap((m): Mark[] => (isStroke(m) ? strokePieces({ ...m, points: m.points.map(roundPoint) }) : [m])),
  removed: step.removed,
});

/** The stroke a mark belongs to: a piece's id is its stroke's id plus "-001", "-002"... (strokePieces). */
const strokeIdOf = (id: string): string => id.replace(/-\d{3}$/, "");

/** The marks to erase when the eraser touches `touched`: every piece of each stroke touched, from `marks` on the page. */
export function wholeStrokes(marks: readonly Mark[], touched: readonly Stroke[]): Stroke[] {
  const strokes = new Set(touched.map((m) => strokeIdOf(m.id)));
  return marks.filter(isStroke).filter((m) => strokes.has(strokeIdOf(m.id)));
}
