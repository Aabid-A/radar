/**
 * A mark: one thing the reader put on a page of a paper's PDF: a pen or highlighter stroke, a typed note pinned to
 * a spot (#144), or highlighted text (#145). Kept per paper and page, in page coordinates: PDF points from
 * the page's top-left corner at scale 1, so a mark lines up with the text at any zoom or screen size (ADR 0012).
 *
 * Pure: the reader in the browser and the store on the server share it.
 */

/** The kinds of stroke. A new kind of mark adds its own type to `Mark`. */
export const STROKE_KINDS = ["pen", "highlighter"] as const;
export type StrokeKind = (typeof STROKE_KINDS)[number];

/** Colours by name, so the look stays in the design tokens (`--mark-<colour>`) and an export can map them too. */
export const MARK_COLOURS = {
  pen: ["ink", "red", "blue"],
  highlighter: ["yellow", "green", "pink"],
} as const satisfies Record<StrokeKind, readonly string[]>;
export type MarkColour = (typeof MARK_COLOURS)[StrokeKind][number];

/** One sample of a stroke: x and y in page coordinates, and the pen's pressure from 0 to 1. */
export type StrokePoint = [x: number, y: number, pressure: number];

export type Stroke = {
  id: string;
  /** 1 for the first page. */
  page: number;
  kind: StrokeKind;
  colour: MarkColour;
  /** The stroke's width at full pressure, in page units. */
  size: number;
  points: StrokePoint[];
};

/** A typed note pinned to a spot on a page. */
export type Note = {
  id: string;
  page: number;
  kind: "note";
  /** The spot the note is pinned to, in page coordinates. */
  x: number;
  y: number;
  text: string;
};

/** A rectangle in page coordinates: its top-left corner, width and height. */
export type PageRect = [x: number, y: number, width: number, height: number];

/**
 * Text the reader highlighted: one rectangle per line of the selection (a line split by a column's gap gets one per
 * side), and the words themselves, so the reader can find what they highlighted and an export can draw it (#146).
 * Its colours are the highlighter's.
 */
export type TextHighlight = {
  id: string;
  page: number;
  kind: "text-highlight";
  colour: HighlightColour;
  rects: PageRect[];
  text: string;
};
export type HighlightColour = (typeof MARK_COLOURS)["highlighter"][number];

export type Mark = Stroke | Note | TextHighlight;

export const isNote = (m: Mark): m is Note => m.kind === "note";
export const isTextHighlight = (m: Mark): m is TextHighlight => m.kind === "text-highlight";
/** By name, so a further kind of mark is never taken for a stroke. */
export const isStroke = (m: Mark): m is Stroke => (STROKE_KINDS as readonly string[]).includes(m.kind);

/**
 * Limits on what the server keeps, far above a real stroke, note or highlight. Text is counted in UTF-16 code units, as
 * a textarea's maxLength counts it.
 *
 * Each mark at its limits still fits in a keepalive save (KEEPALIVE_BYTES, 60 KiB, in src/app/read/marks-saver.ts).
 * A note's text is at most 24 KB of JSON (every unit escaped as \uXXXX). A highlight's text holds no control
 * characters or broken pairs (ESCAPED_IN_JSON), so no unit is escaped and each is at most 3 bytes: 8,000 units are at most 24 KB, and 400 rectangles
 * at most 400 x 40 bytes ("[-19999.99,-19999.99,19999.99,19999.99],"), 16 KB.
 */
export const MARK_LIMITS = {
  points: 4000,
  page: 5000,
  coordinate: 20_000,
  size: 60,
  idLength: 64,
  perSave: 500,
  noteText: 4000,
  highlightRects: 400,
  highlightText: 8000,
} as const;

/**
 * What a highlight's text never holds, as JSON would escape each at 6 bytes: control characters, and half of a
 * character that takes two UTF-16 units (a surrogate without its pair).
 */
export const ESCAPED_IN_JSON = /[\u0000-\u001f\u007f-\u009f]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

const ID = /^[A-Za-z0-9_-]+$/;
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** The mark if `raw` is a valid one, rounded to keep the stored text small; otherwise undefined. */
export function parseMark(raw: unknown): Mark | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || r.id.length > MARK_LIMITS.idLength || !ID.test(r.id)) return undefined;
  if (!Number.isInteger(r.page) || (r.page as number) < 1 || (r.page as number) > MARK_LIMITS.page) return undefined;
  if (r.kind === "note") return parseNote(r.id, r.page as number, r);
  if (r.kind === "text-highlight") return parseTextHighlight(r.id, r.page as number, r);
  if (!(STROKE_KINDS as readonly unknown[]).includes(r.kind)) return undefined;
  const kind = r.kind as StrokeKind;
  if (!(MARK_COLOURS[kind] as readonly unknown[]).includes(r.colour)) return undefined;
  if (!finite(r.size) || r.size <= 0 || r.size > MARK_LIMITS.size) return undefined;
  if (!Array.isArray(r.points) || r.points.length === 0 || r.points.length > MARK_LIMITS.points) return undefined;
  const points: StrokePoint[] = [];
  for (const p of r.points) {
    if (!Array.isArray(p) || p.length !== 3 || !p.every(finite)) return undefined;
    const [x, y, pressure] = p as number[];
    if (Math.abs(x!) > MARK_LIMITS.coordinate || Math.abs(y!) > MARK_LIMITS.coordinate) return undefined;
    points.push(roundPoint([x!, y!, pressure!]));
  }
  return { id: r.id, page: r.page as number, kind, colour: r.colour as MarkColour, size: round(r.size, 2), points };
}

function parseNote(id: string, page: number, r: Record<string, unknown>): Note | undefined {
  if (!finite(r.x) || !finite(r.y) || Math.abs(r.x) > MARK_LIMITS.coordinate || Math.abs(r.y) > MARK_LIMITS.coordinate) return undefined;
  if (typeof r.text !== "string" || r.text.length > MARK_LIMITS.noteText || r.text.trim() === "") return undefined;
  return { id, page, kind: "note", x: round(r.x, 2), y: round(r.y, 2), text: r.text };
}

function parseTextHighlight(id: string, page: number, r: Record<string, unknown>): TextHighlight | undefined {
  if (!(MARK_COLOURS.highlighter as readonly unknown[]).includes(r.colour)) return undefined;
  if (typeof r.text !== "string" || r.text.length > MARK_LIMITS.highlightText || ESCAPED_IN_JSON.test(r.text)) return undefined;
  if (!Array.isArray(r.rects) || r.rects.length === 0 || r.rects.length > MARK_LIMITS.highlightRects) return undefined;
  const rects: PageRect[] = [];
  for (const rect of r.rects) {
    if (!Array.isArray(rect) || rect.length !== 4 || !rect.every(finite)) return undefined;
    const [x, y, width, height] = rect as number[];
    if (Math.abs(x!) > MARK_LIMITS.coordinate || Math.abs(y!) > MARK_LIMITS.coordinate) return undefined;
    // at least what rounding keeps, so a stored rectangle is never refused when it is read back
    if (width! < 0.01 || height! < 0.01 || width! > MARK_LIMITS.coordinate || height! > MARK_LIMITS.coordinate) return undefined;
    rects.push(roundRect([x!, y!, width!, height!]));
  }
  return { id, page, kind: "text-highlight", colour: r.colour as HighlightColour, rects, text: r.text };
}

const round = (n: number, places: number) => Math.round(n * 10 ** places) / 10 ** places;

/** A point as it is stored: x and y to a hundredth of a page unit, pressure clamped to 0-1 in thousandths. */
export const roundPoint = ([x, y, pressure]: StrokePoint): StrokePoint => [round(x, 2), round(y, 2), round(Math.min(1, Math.max(0, pressure)), 3)];

/** A rectangle as it is stored: each number to a hundredth of a page unit. */
export const roundRect = ([x, y, width, height]: PageRect): PageRect => [round(x, 2), round(y, 2), round(width, 2), round(height, 2)];

/** A change to a paper's marks: marks to add (or replace, by id) and ids to remove. */
export type MarksChange = { add: Mark[]; remove: string[] };

/** The change if `raw` is a valid one; undefined if anything in it is not. */
export function parseMarksChange(raw: unknown): MarksChange | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { add, remove } = raw as Record<string, unknown>;
  if (!Array.isArray(add) || !Array.isArray(remove) || add.length + remove.length > MARK_LIMITS.perSave) return undefined;
  const marks = add.map(parseMark);
  if (marks.some((m) => !m)) return undefined;
  if (!remove.every((id) => typeof id === "string" && id.length <= MARK_LIMITS.idLength && ID.test(id))) return undefined;
  return { add: marks as Mark[], remove: remove as string[] };
}

/**
 * Changes not yet saved, kept as the latest state of each mark: present or removed. Drawing a stroke and undoing it
 * before a save sends a remove only; erasing and undoing sends the mark again. Either way the server ends where the
 * reader did.
 */
export class PendingMarks {
  private latest = new Map<string, Mark | null>();

  add(mark: Mark): void {
    this.latest.set(mark.id, mark);
  }

  remove(id: string): void {
    this.latest.set(id, null);
  }

  get size(): number {
    return this.latest.size;
  }

  /** Everything pending, as one change, keeping it pending. */
  peek(): MarksChange {
    const change: MarksChange = { add: [], remove: [] };
    for (const [id, mark] of this.latest) {
      if (mark) change.add.push(mark);
      else change.remove.push(id);
    }
    return change;
  }

  /** Everything pending, as one change, and forgets it. Put it back with `restore` if the save fails. */
  take(): MarksChange {
    const change = this.peek();
    this.latest.clear();
    return change;
  }

  /** Puts back a change that didn't save, under anything that changed since. */
  restore(change: MarksChange): void {
    const newer = this.latest;
    this.latest = new Map<string, Mark | null>([...change.add.map((m) => [m.id, m] as const), ...change.remove.map((id) => [id, null] as const)]);
    for (const [id, mark] of newer) this.latest.set(id, mark);
  }
}

const utf8 = new TextEncoder();
/** The size of a value as JSON, in bytes: a note's text may hold any character. */
const jsonBytes = (value: unknown): number => utf8.encode(JSON.stringify(value)).length;

/** The size of a change as JSON, in bytes. */
export const changeBytes = (change: MarksChange): number => jsonBytes(change);

/**
 * Splits a change into changes of at most `items` marks and ids and, where one mark allows it, at most `bytes` of JSON.
 * A mark bigger than `bytes` on its own gets a change of its own. Nothing is lost or repeated.
 */
export function splitChange(change: MarksChange, limits: { items: number; bytes: number }): MarksChange[] {
  const empty = (): MarksChange => ({ add: [], remove: [] });
  const base = changeBytes(empty());
  const parts: MarksChange[] = [];
  let part = empty();
  let size = base;
  let count = 0;
  const put = (bytes: number, into: (p: MarksChange) => void) => {
    if (count > 0 && (count >= limits.items || size + bytes > limits.bytes)) {
      parts.push(part);
      part = empty();
      size = base;
      count = 0;
    }
    into(part);
    size += bytes;
    count++;
  };
  for (const id of change.remove) put(jsonBytes(id) + 1, (p) => p.remove.push(id));
  for (const mark of change.add) put(jsonBytes(mark) + 1, (p) => p.add.push(mark));
  if (count > 0) parts.push(part);
  return parts;
}

/** A page's size in page units: the PDF page at scale 1, rotation applied. */
export type PageSize = { width: number; height: number };

/** A point on screen (as a pointer event gives it) in page coordinates, given where the page is drawn on screen. */
export function toPagePoint(client: { x: number; y: number }, drawn: { left: number; top: number; width: number; height: number }, page: PageSize): [number, number] {
  return [((client.x - drawn.left) / drawn.width) * page.width, ((client.y - drawn.top) / drawn.height) * page.height];
}

/** Whether an eraser at `at` with radius `radius` (page units) touches the stroke. */
export function touchesStroke(stroke: Stroke, at: [number, number], radius: number): boolean {
  const reach = radius + stroke.size / 2;
  const pts = stroke.points;
  if (pts.length === 1) return Math.hypot(pts[0]![0] - at[0], pts[0]![1] - at[1]) <= reach;
  for (let i = 1; i < pts.length; i++) {
    if (distanceToSegment(at, pts[i - 1]!, pts[i]!) <= reach) return true;
  }
  return false;
}

function distanceToSegment(p: [number, number], a: StrokePoint, b: StrokePoint): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length2 = dx * dx + dy * dy;
  const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** A new mark's id: the time first, so ids sort in the order marks were made, then a random part. */
export function newMarkId(now: number = Date.now(), random: () => number = Math.random): string {
  const tail = Array.from({ length: 8 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(random() * 36)]).join("");
  return `${now.toString(36).padStart(9, "0")}-${tail}`;
}
