/** One piece of text PDF.js found on a page, with where it starts and how wide it is, in PDF units. */
type TextPiece = { str: string; hasEOL?: boolean; transform?: number[]; width?: number };

/**
 * A page's text from PDF.js's pieces: a line break where PDF.js says a line ends, and a space between two pieces on a
 * line that sit apart with no space of their own (some PDFs place each word separately).
 */
export function joinPieces(pieces: readonly TextPiece[]): string {
  let text = "";
  let end: number | undefined;
  for (const p of pieces) {
    const x = p.transform?.[4];
    const size = Math.abs(p.transform?.[0] ?? 0) || 10;
    if (end !== undefined && x !== undefined && x - end > size * 0.15 && text && !/\s$/.test(text) && !/^\s/.test(p.str)) text += " ";
    text += p.str;
    if (p.hasEOL) {
      text += "\n";
      end = undefined;
    } else {
      end = x === undefined || p.width === undefined ? undefined : x + p.width;
    }
  }
  return text;
}

/**
 * The text of each page of a PDF, first page first, read on the laptop with PDF.js (the library the reader draws pages
 * with). A page with no text (a scanned image) gives "". Throws when the file isn't a PDF PDF.js can open.
 */
export async function pdfPageTexts(pdf: Uint8Array): Promise<string[]> {
  const { getDocument } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // a copy: PDF.js takes the buffer over, and the caller may keep using its own
  const task = getDocument({ data: pdf.slice(), disableFontFace: true, verbosity: 0 });
  const doc = await task.promise;
  try {
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      pages.push(joinPieces(content.items.filter((i): i is TextPiece & typeof i => "str" in i)));
      page.cleanup();
    }
    return pages;
  } finally {
    await task.destroy();
  }
}
