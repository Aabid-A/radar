import { BlendMode, EncryptedPDFError, PDFArray, PDFDocument, PDFHexString, PDFName, PDFString, rgb, type PDFPage } from "@cantoo/pdf-lib";
import { HIGHLIGHT_OPACITY, MARK_HEX, NOTE_HEX, roundedRectPath, strokeOutline } from "./mark-shapes";
import { isNote, isStroke, isTextHighlight, type Mark, type MarkColour, type Note } from "./marks";

/**
 * A marked-up copy of a paper's PDF (#146): highlights and text highlights under the ink, pen
 * strokes over them, and each page note as a PDF note ("sticky note") that other PDF apps open. The PDF given is
 * not changed.
 */

/** A matrix [a, b, c, d, e, f] taking (x, y) to (a x + c y + e, b x + d y + f), as PDF's `cm` operator does. */
export type Matrix = [a: number, b: number, c: number, d: number, e: number, f: number];

/** A box in PDF user space: its two corners. */
export type Box = { x0: number; y0: number; x1: number; y1: number };

/**
 * The matrix from page coordinates (ADR 0012: top-left of the page as shown, y down, `/Rotate` applied) to the PDF's
 * user space (bottom-left of the unrotated page, y up). `box` is the part of the page shown, as PDF.js takes it: the
 * crop box within the media box. `rotation` is the page's `/Rotate`, clockwise.
 */
export function pageToPdf(box: Box, rotation: number): Matrix {
  const { x0, y0, x1, y1 } = box;
  switch ((((rotation % 360) + 360) % 360) as 0 | 90 | 180 | 270) {
    case 90:
      return [0, 1, 1, 0, x0, y0];
    case 180:
      return [-1, 0, 0, 1, x1, y0];
    case 270:
      return [0, -1, -1, 0, x1, y1];
    default:
      return [1, 0, 0, -1, x0, y1];
  }
}

export const applyMatrix = ([a, b, c, d, e, f]: Matrix, [x, y]: [number, number]): [number, number] => [a * x + c * y + e, b * x + d * y + f];

/** The part of a page that is shown, as PDF.js reads it: the crop box clipped to the media box, or the media box. */
function shownBox(page: PDFPage): Box {
  const norm = (r: { x: number; y: number; width: number; height: number }): Box => ({
    x0: Math.min(r.x, r.x + r.width),
    y0: Math.min(r.y, r.y + r.height),
    x1: Math.max(r.x, r.x + r.width),
    y1: Math.max(r.y, r.y + r.height),
  });
  const media = norm(page.getMediaBox());
  const crop = norm(page.getCropBox());
  const clipped = { x0: Math.max(crop.x0, media.x0), y0: Math.max(crop.y0, media.y0), x1: Math.min(crop.x1, media.x1), y1: Math.min(crop.y1, media.y1) };
  return clipped.x1 > clipped.x0 && clipped.y1 > clipped.y0 ? clipped : media;
}

/** `#rrggbb` as red, green and blue from 0 to 1. */
const channels = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
const colour = (name: MarkColour) => rgb(...channels(MARK_HEX[name]));

/** A note's icon in the PDF, in points, and its colour: the reader's amber marker. */
const NOTE_ICON = 20;
const NOTE_FILL = channels(NOTE_HEX);
/** Print, NoZoom and NoRotate: the icon prints and stays upright at one size, as PDF apps draw a note. */
const NOTE_FLAGS = 4 | 8 | 16;

/** Why a PDF can't take its marks: "locked", it is encrypted; "unreadable", it isn't a PDF pdf-lib can read. */
export type Unexportable = "locked" | "unreadable";

/** Thrown by exportMarkedPdf when the PDF can't take its marks, with the reason the reader is told. */
export class UnexportablePdfError extends Error {
  constructor(
    readonly reason: Unexportable,
    options?: ErrorOptions,
  ) {
    super(reason === "locked" ? "the PDF is encrypted" : "the PDF couldn't be read", options);
  }
}

/**
 * The paper's PDF with `marks` drawn in. Marks on pages the PDF doesn't have are left out. Throws an
 * UnexportablePdfError if `pdf` is encrypted or isn't a PDF pdf-lib can read; a failure while drawing the marks is
 * thrown as it is.
 */
export async function exportMarkedPdf(pdf: Uint8Array, marks: readonly Mark[], now: Date = new Date()): Promise<Uint8Array> {
  const { doc, pages } = await loadPdf(pdf);
  const byPage = new Map<number, Mark[]>();
  for (const m of marks) {
    if (m.page > pages.length) continue;
    byPage.set(m.page, [...(byPage.get(m.page) ?? []), m]);
  }
  for (const [number, onPage] of byPage) {
    const page = pages[number - 1]!;
    const toPdf = pageToPdf(shownBox(page), page.getRotation().angle);
    drawMarks(page, toPdf, onPage);
    for (const note of onPage.filter(isNote)) addNote(doc, page, toPdf, note, now);
  }
  return doc.save({ updateFieldAppearances: false });
}

/**
 * The PDF and its pages, read to write marks into, or an UnexportablePdfError saying why they can't be. pdf-lib reads
 * a broken file without complaint and fails only at its pages, so reading them is part of loading.
 */
async function loadPdf(pdf: Uint8Array): Promise<{ doc: PDFDocument; pages: PDFPage[] }> {
  let doc: PDFDocument;
  let pages: PDFPage[];
  try {
    doc = await PDFDocument.load(pdf, { updateMetadata: false });
    pages = doc.getPages();
  } catch (e) {
    throw new UnexportablePdfError(e instanceof EncryptedPDFError ? "locked" : "unreadable", { cause: e });
  }
  if (doc.isEncrypted) throw new UnexportablePdfError("locked");
  return { doc, pages };
}

/**
 * Draws a page's strokes and text highlights. pdf-lib wraps the page's own drawing in q ... Q before the first mark
 * (autoNormalizeCTM), so a transform the page leaves behind can't move the marks.
 */
function drawMarks(page: PDFPage, toPdf: Matrix, marks: Mark[]): void {
  const strokes = marks.filter(isStroke);
  const highlights = marks.filter(isTextHighlight);
  // drawSvgPath flips y itself (SVG's y runs down): the matrix undoes that flip before taking page coordinates to the PDF
  const [a, b, c, d, e, f] = toPdf;
  const matrix: Matrix = [a, b, -c, -d, e, f];
  const under = { opacity: HIGHLIGHT_OPACITY, blendMode: BlendMode.Multiply, matrix, x: 0, y: 0 };
  // highlights under the ink, as on screen
  for (const h of highlights) for (const rect of h.rects) draw(page, roundedRectPath(rect), { ...under, color: colour(h.colour) });
  for (const s of strokes) if (s.kind === "highlighter") draw(page, strokeOutline(s.kind, s.size, s.points), { ...under, color: colour(s.colour) });
  for (const s of strokes) if (s.kind === "pen") draw(page, strokeOutline(s.kind, s.size, s.points), { matrix, x: 0, y: 0, color: colour(s.colour) });
}

function draw(page: PDFPage, path: string, options: Parameters<PDFPage["drawSvgPath"]>[1]): void {
  if (path) page.drawSvgPath(path, options);
}

/**
 * A page note as a PDF Text annotation: its icon's corner on the spot, the icon up and to the right of it as the
 * reader's marker sits, its text as the note's contents. Each PDF app draws a note's icon its own way, in its colour
 * (`C`); one given in the file (`AP`) is drawn badly by Apple's PDFKit (Preview, Files), so there is none.
 */
function addNote(doc: PDFDocument, page: PDFPage, toPdf: Matrix, note: Note, now: Date): void {
  // the icon's square in page coordinates, then its corners in the PDF: whichever way the page is turned, the box holds it
  const corners = [
    [note.x, note.y - NOTE_ICON],
    [note.x + NOTE_ICON, note.y],
  ].map((p) => applyMatrix(toPdf, p as [number, number]));
  const xs = corners.map((p) => p[0]);
  const ys = corners.map((p) => p[1]);
  const rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const ctx = doc.context;
  const annot = ctx.obj({
    Type: "Annot",
    Subtype: "Text",
    Rect: rect,
    Contents: PDFHexString.fromText(note.text),
    NM: PDFString.of(note.id),
    T: PDFHexString.fromText("Radar"),
    M: PDFString.fromDate(now),
    Name: "Note",
    C: NOTE_FILL,
    F: NOTE_FLAGS,
    Open: false,
    P: page.ref,
  });
  const ref = ctx.register(annot);
  const annots = page.node.lookupMaybe(PDFName.of("Annots"), PDFArray);
  if (annots) annots.push(ref);
  else page.node.set(PDFName.of("Annots"), ctx.obj([ref]));
}
