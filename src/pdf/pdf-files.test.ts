import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPdfFiles, pdfFileName } from "./pdf-files";

const PDF = new TextEncoder().encode("%PDF-1.7 fake");
const paper = (id: string) => ({ id, pdfUrl: null });
let dir: string;

beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), "radar-pdfs-"))));
afterEach(async () => rm(dir, { recursive: true, force: true }));

describe("pdfFileName", () => {
  it.each([
    ["2401.01234", "2401.01234.pdf"],
    ["2401.01234v2", "2401.01234v2.pdf"],
    ["cs/0501001", "cs_0501001.pdf"],
    ["math.AG/0601001v1", "math.AG_0601001v1.pdf"],
  ])("names %s %s", (id, name) => expect(pdfFileName(id)).toBe(name));

  it.each(["../radar.db", "2401.01234/../../x", "", "a b"])("gives no name to %j", (id) => expect(pdfFileName(id)).toBeUndefined());
});

describe("createPdfFiles", () => {
  it("fetches a PDF once and reads the copy after", async () => {
    const fetchPdf = vi.fn(async () => PDF);
    const files = createPdfFiles({ dir, fetchPdf });
    expect(await files.get(paper("2401.01234"))).toEqual({ pdf: PDF });
    // a fresh instance, as after a restart, still finds the copy
    expect(await createPdfFiles({ dir, fetchPdf }).get(paper("2401.01234"))).toEqual({ pdf: PDF });
    expect(fetchPdf).toHaveBeenCalledTimes(1);
    expect(await readdir(dir)).toEqual(["2401.01234.pdf"]);
  });

  it("shares one fetch between two opens at once", async () => {
    let finish: (b: Uint8Array) => void = () => {};
    const fetchPdf = vi.fn(() => new Promise<Uint8Array>((r) => (finish = r)));
    const files = createPdfFiles({ dir, fetchPdf });
    const both = Promise.all([files.get(paper("2401.01234")), files.get(paper("2401.01234"))]);
    await vi.waitFor(() => expect(fetchPdf).toHaveBeenCalled());
    finish(PDF);
    expect(await both).toEqual([{ pdf: PDF }, { pdf: PDF }]);
    expect(fetchPdf).toHaveBeenCalledTimes(1);
  });

  it("says the source can't be reached, keeps nothing, and tries again next time", async () => {
    const onError = vi.fn();
    const fetchPdf = vi.fn().mockRejectedValueOnce(new Error("arXiv PDF request failed with status 503")).mockResolvedValueOnce(PDF);
    const files = createPdfFiles({ dir, fetchPdf, onError });
    expect(await files.get(paper("2401.01234"))).toEqual({ missing: "unreachable" });
    expect(onError).toHaveBeenCalledWith("2401.01234", expect.any(Error));
    expect(await readdir(dir)).toEqual([]);
    expect(await files.get(paper("2401.01234"))).toEqual({ pdf: PDF });
  });

  it("says when the source has no PDF", async () => {
    expect(await createPdfFiles({ dir, fetchPdf: async () => undefined }).get(paper("2401.01234"))).toEqual({ missing: "not-at-source" });
  });

  it("says whether a copy is kept, without fetching one", async () => {
    const fetchPdf = vi.fn(async () => PDF);
    const files = createPdfFiles({ dir, fetchPdf });
    expect(await files.has(paper("2401.01234"))).toBe(false);
    await files.get(paper("2401.01234"));
    expect(await files.has(paper("2401.01234"))).toBe(true);
    expect(await files.has(paper("../secret"))).toBe(false);
    expect(fetchPdf).toHaveBeenCalledTimes(1);
  });

  it("fetches nothing for an id that isn't arXiv's", async () => {
    const fetchPdf = vi.fn(async () => PDF);
    expect(await createPdfFiles({ dir, fetchPdf }).get(paper("../secret"))).toBeUndefined();
    expect(fetchPdf).not.toHaveBeenCalled();
  });
});
