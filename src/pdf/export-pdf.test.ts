import { concatTransformationMatrix, decodePDFRawStream, degrees, PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream } from "@cantoo/pdf-lib";
import type { PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { applyMatrix, exportMarkedPdf, pageToPdf, UnexportablePdfError } from "./export-pdf";
import { HIGHLIGHT_OPACITY, MARK_HEX } from "./mark-shapes";
import type { Mark, Note, Stroke, TextHighlight } from "./marks";

const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
const OP_NAMES = Object.fromEntries(Object.entries(pdfjs.OPS).map(([name, code]) => [code, name]));

/**
 * A small PDF with the page set-ups an export must undo (ADR 0012): a plain page, one turned by /Rotate 90, one whose
 * crop box sits inside a bigger media box, one turned 270 with a crop box off the origin, and one whose own drawing
 * leaves a transform behind.
 */
async function samplePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([200, 300]);
  doc.addPage([200, 300]).setRotation(degrees(90));
  const cropped = doc.addPage([400, 500]);
  cropped.setCropBox(50, 60, 300, 400);
  const turned = doc.addPage([400, 500]);
  turned.setMediaBox(-100, -50, 400, 500);
  turned.setCropBox(-20, 10, 250, 350);
  turned.setRotation(degrees(270));
  const leaky = doc.addPage([200, 300]);
  // no q ... Q around it: drawn after it, the marks would be scaled too unless the export guards against it
  leaky.pushOperators(concatTransformationMatrix(2, 0, 0, 2, 0, 0));
  return doc.save();
}

const pen: Stroke = { id: "pen", page: 1, kind: "pen", colour: "red", size: 2, points: [[20, 30, 0.5], [60, 40, 0.5], [100, 90, 0.5]] };
const highlighter: Stroke = { id: "hl", page: 1, kind: "highlighter", colour: "green", size: 12, points: [[30, 150, 0.5], [150, 150, 0.5]] };
const textHighlight = (page: number): TextHighlight => ({ id: `th${page}`, page, kind: "text-highlight", colour: "yellow", rects: [[40, 60, 100, 12], [20, 80, 60, 12]], text: "words" });
const note = (page: number): Note => ({ id: `n${page}`, page, kind: "note", x: 120, y: 70, text: `Note on page ${page}: é ✓ 😀` });

type Fill = { colour: string; opacity?: number; blend?: string; box: [number, number, number, number] };

type Matrix6 = [number, number, number, number, number, number];
const multiply = (m: Matrix6, n: Matrix6): Matrix6 => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/**
 * Every filled path PDF.js finds on the page, outside annotations: its colour, its opacity and blend mode, and its
 * bounding box in page coordinates (the page as the reader shows it, through PDF.js's own viewport).
 */
async function fillsOn(page: PDFPageProxy): Promise<Fill[]> {
  const viewport = page.getViewport({ scale: 1 });
  const { fnArray, argsArray } = await page.getOperatorList();
  type State = { ctm: Matrix6; colour: string; opacity?: number; blend?: string };
  let state: State = { ctm: [1, 0, 0, 1, 0, 0], colour: "#000000" };
  const stack: State[] = [];
  const fills: Fill[] = [];
  let inAnnotation = false;
  let box: [number, number, number, number] | undefined;
  fnArray.forEach((code, i) => {
    const args = argsArray[i] as unknown[];
    switch (OP_NAMES[code]) {
      case "beginAnnotation":
        inAnnotation = true;
        break;
      case "endAnnotation":
        inAnnotation = false;
        break;
      case "save":
        stack.push({ ...state });
        break;
      case "restore":
        state = stack.pop()!;
        break;
      case "transform":
        state.ctm = multiply(state.ctm, args as Matrix6);
        break;
      case "setFillRGBColor":
        state.colour = args[0] as string;
        break;
      case "setGState":
        for (const [key, value] of args[0] as [string, unknown][]) {
          if (key === "ca") state.opacity = value as number;
          if (key === "BM") state.blend = value as string;
        }
        break;
      case "constructPath": {
        const minMax = args[2] as Record<number, number>;
        const corners = [
          [minMax[0]!, minMax[1]!],
          [minMax[2]!, minMax[1]!],
          [minMax[0]!, minMax[3]!],
          [minMax[2]!, minMax[3]!],
        ].map(([x, y]) => viewport.convertToViewportPoint(...applyMatrix(state.ctm, [x!, y!])) as [number, number]);
        const xs = corners.map((c) => c[0]);
        const ys = corners.map((c) => c[1]);
        box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        const op = OP_NAMES[args[0] as number];
        if (!inAnnotation && op?.toLowerCase().includes("fill")) fills.push({ colour: state.colour, opacity: state.opacity, blend: state.blend, box });
        break;
      }
      default:
        if (!inAnnotation && OP_NAMES[code]?.toLowerCase().includes("fill") && box) fills.push({ colour: state.colour, opacity: state.opacity, blend: state.blend, box });
    }
  });
  return fills;
}

async function exported(marks: Mark[]) {
  const out = await exportMarkedPdf(await samplePdf(), marks);
  return pdfjs.getDocument({ data: out.slice() }).promise;
}

const expectBox = (actual: number[], expected: number[], digits = 1) => actual.forEach((v, i) => expect(v).toBeCloseTo(expected[i]!, digits));

describe("pageToPdf", () => {
  it("agrees with PDF.js on every page set-up", async () => {
    const doc = await pdfjs.getDocument({ data: await samplePdf() }).promise;
    const lib = await PDFDocument.load(await samplePdf());
    for (let n = 1; n <= doc.numPages; n++) {
      const viewport = (await doc.getPage(n)).getViewport({ scale: 1 });
      const page = lib.getPage(n - 1);
      const crop = page.getCropBox();
      const media = page.getMediaBox();
      const box = {
        x0: Math.max(crop.x, media.x),
        y0: Math.max(crop.y, media.y),
        x1: Math.min(crop.x + crop.width, media.x + media.width),
        y1: Math.min(crop.y + crop.height, media.y + media.height),
      };
      const matrix = pageToPdf(box, page.getRotation().angle);
      for (const point of [[0, 0], [10, 20], [viewport.width, viewport.height], [viewport.width / 3, viewport.height - 5]] as [number, number][]) {
        const [x, y] = applyMatrix(matrix, point);
        const [ex, ey] = viewport.convertToPdfPoint(...point);
        expect(x).toBeCloseTo(ex, 6);
        expect(y).toBeCloseTo(ey, 6);
      }
    }
  });
});

describe("exportMarkedPdf", () => {
  it("draws text highlights where they were made, at their size, on every page set-up", async () => {
    const doc = await exported([1, 2, 3, 4, 5].map(textHighlight));
    for (let n = 1; n <= 5; n++) {
      const fills = await fillsOn(await doc.getPage(n));
      expect(fills, `page ${n}`).toHaveLength(2);
      expectBox(fills[0]!.box, [40, 60, 140, 72]);
      expectBox(fills[1]!.box, [20, 80, 80, 92]);
    }
  });

  it("draws highlights see-through with multiply, so the words stay readable, in the highlighter's colours", async () => {
    const doc = await exported([textHighlight(1), highlighter]);
    for (const fill of await fillsOn(await doc.getPage(1))) {
      expect(fill.opacity).toBe(HIGHLIGHT_OPACITY);
      expect(fill.blend?.toLowerCase()).toBe("multiply");
    }
    const colours = (await fillsOn(await doc.getPage(1))).map((f) => f.colour);
    expect(colours).toEqual([MARK_HEX.yellow, MARK_HEX.yellow, MARK_HEX.green]);
  });

  it("draws pen strokes solid and over the highlights, around the points they were drawn through", async () => {
    for (const page of [1, 2, 3, 4, 5]) {
      const doc = await exported([{ ...pen, page }, { ...highlighter, page }]);
      const fills = await fillsOn(await doc.getPage(page));
      expect(fills.map((f) => f.colour)).toEqual([MARK_HEX.green, MARK_HEX.red]);
      const ink = fills[1]!;
      expect(ink.opacity).toBeUndefined();
      // the outline holds the points and reaches at most half the stroke's width past them
      const [x0, y0, x1, y1] = ink.box;
      expect(x0).toBeGreaterThanOrEqual(20 - 1 - 0.01);
      expect(x0).toBeLessThanOrEqual(20);
      expect(y0).toBeGreaterThanOrEqual(30 - 1 - 0.01);
      expect(x1).toBeGreaterThanOrEqual(99);
      expect(x1).toBeLessThanOrEqual(100 + 1 + 0.01);
      expect(y1).toBeLessThanOrEqual(90 + 1 + 0.01);
      const hl = fills[0]!.box;
      // the highlighter keeps one width: 12 units across, centred on its line
      expectBox([hl[1], hl[3]], [144, 156], 0);
    }
  });

  it("pins each page note as a PDF note with its text, its icon's corner on the spot", async () => {
    const out = await exportMarkedPdf(await samplePdf(), [1, 2, 3, 4, 5].map(note));
    const doc = await pdfjs.getDocument({ data: out.slice() }).promise;
    const raw = await PDFDocument.load(out);
    for (let n = 1; n <= 5; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      const annots = await page.getAnnotations();
      expect(annots, `page ${n}`).toHaveLength(1);
      const [a] = annots;
      expect(a.subtype).toBe("Text");
      expect(a.contentsObj.str).toBe(`Note on page ${n}: é ✓ 😀`);
      expect(a.titleObj.str).toBe("Radar");
      expect(a.name).toBe("Note");
      expect(a.color).toEqual(new Uint8ClampedArray([0xf0, 0xb4, 0x4c]));
      // the rectangle as written: PDF.js widens a note's to the icon it draws
      const rect = raw.getPage(n - 1).node.Annots()!.lookup(0, PDFDict).lookup(PDFName.of("Rect"), PDFArray).asArray().map((v) => (v as PDFNumber).asNumber());
      const [left, top] = viewport.convertToViewportPoint(rect[0]!, rect[1]!);
      const [right, bottom] = viewport.convertToViewportPoint(rect[2]!, rect[3]!);
      const box = [Math.min(left, right), Math.min(top, bottom), Math.max(left, right), Math.max(top, bottom)];
      expectBox(box, [120, 50, 140, 70]);
    }
  });

  it("wraps the page's own drawing in q ... Q, so a transform it leaves behind can't move the marks in apps that join the streams", async () => {
    const out = await PDFDocument.load(await exportMarkedPdf(await samplePdf(), [{ ...pen, page: 5 }]));
    const contents = out.getPage(4).node.lookup(PDFName.of("Contents"), PDFArray);
    const text = contents.asArray().map((ref) => new TextDecoder().decode(decodePDFRawStream(out.context.lookup(ref) as PDFRawStream).decode()).trim());
    expect(text.slice(0, -1)).toEqual(["q", "2 0 0 2 0 0 cm", "Q"]);
    expect(text.at(-1)).toMatch(/^q\b/);
  });

  it("keeps the page's own annotations beside the notes", async () => {
    const src = await PDFDocument.load(await samplePdf());
    const page = src.getPage(0);
    const link = src.context.register(src.context.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 10, 10] }));
    page.node.set(PDFName.of("Annots"), src.context.obj([link]));
    const out = await exportMarkedPdf(await src.save(), [note(1)]);
    const annots = await (await (await pdfjs.getDocument({ data: out }).promise).getPage(1)).getAnnotations();
    expect(annots.map((a: { subtype: string }) => a.subtype).sort()).toEqual(["Link", "Text"]);
  });

  it("leaves the PDF it was given unchanged, keeps every page and skips marks on pages it lacks", async () => {
    const pdf = await samplePdf();
    const before = pdf.slice();
    const out = await exportMarkedPdf(pdf, [pen, note(1), { ...pen, id: "far", page: 99 }]);
    expect(pdf).toEqual(before);
    const doc = await pdfjs.getDocument({ data: out }).promise;
    expect(doc.numPages).toBe(5);
    expect(await fillsOn(await doc.getPage(5))).toEqual([]);
  });

  it("refuses something that isn't a PDF", async () => {
    await expect(exportMarkedPdf(new TextEncoder().encode("<html>"), [])).rejects.toThrow();
  });

  it("says a PDF it can't read is unreadable, and an encrypted one locked", async () => {
    await expect(exportMarkedPdf(new TextEncoder().encode("<html>"), [])).rejects.toMatchObject({ reason: "unreadable" });
    const doc = await PDFDocument.create();
    doc.addPage([200, 300]);
    doc.encrypt({ userPassword: "secret", ownerPassword: "owner" });
    await expect(exportMarkedPdf(await doc.save(), [])).rejects.toMatchObject({ reason: "locked" });
  });

  it("leaves a failure while drawing the marks as an error of its own, not a PDF it can't read", async () => {
    // a highlight with no lines to draw: drawing it throws, though the PDF is fine
    const broken = { ...textHighlight(1), rects: null } as unknown as Mark;
    const failure = await exportMarkedPdf(await samplePdf(), [broken]).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(UnexportablePdfError);
  });
});
