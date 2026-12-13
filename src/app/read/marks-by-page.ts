import { MARK_LIMITS, type Mark, type MarksChange } from "@/pdf/marks";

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

/** The most points kept in one stored stroke: half the server's limit, so a piece is never refused. */
export const STROKE_PIECE_POINTS = MARK_LIMITS.points / 2;

/**
 * A long stroke as pieces the server takes, each starting where the one before ended, so they draw as one line. The
 * first keeps the stroke's id; the others add "-001", "-002"..., which sort after it.
 */
export function strokePieces(mark: Mark, max = STROKE_PIECE_POINTS): Mark[] {
  if (mark.points.length <= max) return [mark];
  const pieces: Mark[] = [];
  for (let start = 0, k = 0; start < mark.points.length - 1; start += max - 1, k++) {
    pieces.push({ ...mark, id: k === 0 ? mark.id : `${mark.id}-${String(k).padStart(3, "0")}`, points: mark.points.slice(start, start + max) });
  }
  return pieces;
}

/** A step with every long stroke in pieces, so all of it is saved; undo then takes back every piece. */
export const storableStep = (step: Step): Step => ({ added: step.added.flatMap((m) => strokePieces(m)), removed: step.removed });
