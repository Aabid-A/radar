import { PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import { describe, expect, it } from "vitest";
import { joinPieces, pdfPageTexts } from "./page-text";

async function pdfWith(pages: string[][]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = doc.addPage([400, 400]);
    lines.forEach((line, i) => page.drawText(line, { x: 40, y: 350 - i * 20, size: 12, font }));
  }
  return doc.save();
}

describe("reading the text of each page of a PDF", () => {
  it("gives each page's text, first page first, line by line", async () => {
    const pdf = await pdfWith([["A first page about plans."], ["Second page, first line.", "Second line of it."], []]);
    const pages = await pdfPageTexts(pdf);
    expect(pages).toHaveLength(3);
    expect(pages[0]).toContain("A first page about plans.");
    expect(pages[1]).toMatch(/Second page, first line\.\s+Second line of it\./);
    expect(pages[2]!.trim()).toBe("");
  });

  it("leaves the caller's bytes as they were", async () => {
    const pdf = await pdfWith([["Some text."]]);
    const before = pdf.slice();
    await pdfPageTexts(pdf);
    expect(pdf).toEqual(before);
  });

  it("throws for a file that isn't a PDF", async () => {
    await expect(pdfPageTexts(new TextEncoder().encode("<html>not found</html>"))).rejects.toThrow();
  });
});

describe("joining PDF.js's pieces of text", () => {
  it("breaks lines where PDF.js says, and spaces words placed apart with no space of their own", () => {
    const at = (x: number) => [10, 0, 0, 10, x, 0];
    expect(
      joinPieces([
        { str: "Plans", transform: at(0), width: 25 },
        { str: "work", transform: at(30), width: 20, hasEOL: true },
        { str: "veri", transform: at(0), width: 18 },
        { str: "fier", transform: at(18), width: 18 },
        { str: " now", transform: at(40), width: 18 },
      ]),
    ).toBe("Plans work\nverifier now");
  });
});
