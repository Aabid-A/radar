import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// rename fails as a full disk or a locked folder would; everything else is the real file system
const failRename = vi.hoisted(() => ({ on: false }));
vi.mock("node:fs/promises", async (importOriginal) => {
  const real = await importOriginal<typeof import("node:fs/promises")>();
  return { ...real, rename: (...args: Parameters<typeof real.rename>) => (failRename.on ? Promise.reject(new Error("ENOSPC: no space left on device")) : real.rename(...args)) };
});

const { createPdfFiles } = await import("./pdf-files");
const PDF = new TextEncoder().encode("%PDF-1.7 fake");
let dir: string;

beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), "radar-pdfs-"))));
afterEach(async () => {
  failRename.on = false;
  await rm(dir, { recursive: true, force: true });
});

describe("createPdfFiles when the copy can't be written", () => {
  it("still gives the reader the PDF, leaves no partial file, and fetches again next time", async () => {
    failRename.on = true;
    const onError = vi.fn();
    const fetchPdf = vi.fn(async () => PDF);
    const files = createPdfFiles({ dir, fetchPdf, onError });
    expect(await files.get({ id: "2401.01234", pdfUrl: null })).toEqual({ pdf: PDF });
    expect(await readdir(dir)).toEqual([]);
    expect(onError).toHaveBeenCalledWith("2401.01234", expect.any(Error));

    failRename.on = false;
    expect(await files.get({ id: "2401.01234", pdfUrl: null })).toEqual({ pdf: PDF });
    expect(await readdir(dir)).toEqual(["2401.01234.pdf"]);
    expect(fetchPdf).toHaveBeenCalledTimes(2);
  });
});
