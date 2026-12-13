import { access, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Paper } from "@/sources/arxiv/types";

type PaperRef = Pick<Paper, "id" | "pdfUrl">;

/** A paper's PDF, read from disk or fetched once, or why there is none. */
export type PdfResult = { pdf: Uint8Array } | { missing: "not-at-source" | "unreachable" };

/**
 * arXiv ids, new style ("2401.01234v2") and old ("cs/0501001", "math.AG/0601001v1"). Anything else gets no file name,
 * so an id can never reach outside the folder.
 */
const ARXIV_ID = /^(\d{4}\.\d{4,5}|[a-z-]+(\.[A-Z]{2})?\/\d{7})(v\d+)?$/;

/** The PDF's file name: the id with its slash turned into "_", or undefined for an id that isn't arXiv's. */
export function pdfFileName(paperId: string): string | undefined {
  return ARXIV_ID.test(paperId) ? `${paperId.replace("/", "_")}.pdf` : undefined;
}

export type PdfFileDeps = {
  /** The folder the PDFs are kept in: data/pdfs on the laptop (ADR 0012). */
  dir: string;
  /** Fetches the PDF from its source: undefined when the source has none, throws when it can't be reached. */
  fetchPdf: (paper: PaperRef) => Promise<Uint8Array | undefined>;
  /** Told why a fetch or keeping the copy failed. Never told anything personal: the error is the source's or the disk's. */
  onError?: (paperId: string, error: unknown) => void;
};

/**
 * Keeps each paper's PDF on disk: the first open fetches it from the source, every later open reads the copy. Two
 * opens at once share one fetch. A failed fetch or write keeps nothing, so the next open tries again.
 */
export function createPdfFiles(deps: PdfFileDeps) {
  const inFlight = new Map<string, Promise<PdfResult>>();

  async function readCopy(file: string): Promise<Uint8Array | undefined> {
    try {
      return new Uint8Array(await readFile(file));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw e;
    }
  }

  async function fetchAndKeep(paper: PaperRef, file: string): Promise<PdfResult> {
    let pdf: Uint8Array | undefined;
    try {
      pdf = await deps.fetchPdf(paper);
    } catch (e) {
      deps.onError?.(paper.id, e);
      return { missing: "unreachable" };
    }
    if (!pdf) return { missing: "not-at-source" };
    // written beside it and renamed, so a reader never sees half a file
    const partial = `${file}.${process.pid}.part`;
    try {
      await mkdir(deps.dir, { recursive: true });
      await writeFile(partial, pdf);
      await rename(partial, file);
    } catch (e) {
      // no copy kept (a full disk, say): the reader still gets the PDF, and the next open fetches it again
      await rm(partial, { force: true }).catch(() => {});
      deps.onError?.(paper.id, e);
    }
    return { pdf };
  }

  return {
    /** Whether the laptop already keeps a copy, so an open won't wait for arXiv. */
    async has(paper: Pick<Paper, "id">): Promise<boolean> {
      const name = pdfFileName(paper.id);
      if (!name) return false;
      return access(join(deps.dir, name)).then(
        () => true,
        () => false,
      );
    },

    /** The paper's PDF. Undefined for an id that isn't arXiv's. */
    async get(paper: PaperRef): Promise<PdfResult | undefined> {
      const paperId = paper.id;
      const name = pdfFileName(paperId);
      if (!name) return undefined;
      const file = join(deps.dir, name);
      const copy = await readCopy(file);
      if (copy) return { pdf: copy };
      let pending = inFlight.get(paperId);
      if (!pending) {
        pending = fetchAndKeep(paper, file).finally(() => inFlight.delete(paperId));
        inFlight.set(paperId, pending);
      }
      return pending;
    },
  };
}
