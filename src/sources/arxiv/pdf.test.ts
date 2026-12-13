import { describe, expect, it, vi } from "vitest";
import { createArxivPdfFetcher, isPdf } from "./pdf";

const PDF = new TextEncoder().encode("%PDF-1.5\n...");

describe("createArxivPdfFetcher", () => {
  it("fetches the paper's own PDF link, over https, with Radar's User-Agent", async () => {
    const fetch = vi.fn(async () => new Response(PDF));
    const get = createArxivPdfFetcher({ fetch, sleep: async () => {} });
    expect(await get({ id: "2401.01234", pdfUrl: "http://arxiv.org/pdf/2401.01234v2" })).toEqual(PDF);
    expect(fetch).toHaveBeenCalledWith("https://arxiv.org/pdf/2401.01234v2", expect.objectContaining({ headers: { "User-Agent": "radar-pdf-reader/0.1" } }));
  });

  it("answers undefined when arXiv has no PDF", async () => {
    const get = createArxivPdfFetcher({ fetch: async () => new Response("", { status: 404 }) });
    expect(await get({ id: "2401.01234", pdfUrl: null })).toBeUndefined();
  });

  it("refuses an answer that isn't a PDF", async () => {
    const get = createArxivPdfFetcher({ fetch: async () => new Response("<html>not here</html>") });
    await expect(get({ id: "2401.01234", pdfUrl: null })).rejects.toThrow("isn't a PDF");
  });
});

describe("isPdf", () => {
  it("checks the header", () => {
    expect(isPdf(PDF)).toBe(true);
    expect(isPdf(new TextEncoder().encode("<!doctype html>"))).toBe(false);
  });
});
