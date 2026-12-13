import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PDF_DIR, paperPdfs } from "./paper-pdfs";

describe("paperPdfs", () => {
  it("keeps the PDFs in data/pdfs, beside the database (ADR 0012)", () => {
    expect(PDF_DIR).toBe(join("data", "pdfs"));
  });

  it("gives no PDF, and fetches nothing, for an id that isn't arXiv's", async () => {
    expect(await paperPdfs.get({ id: "../radar.db", pdfUrl: null })).toBeUndefined();
  });
});
