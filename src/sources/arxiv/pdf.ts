import { IMPORT_CONFIG } from "@/config/industries";
import { createPoliteByteFetcher } from "../polite-fetch";
import { ArxivError } from "./client";
import { pdfLink } from "./parse";
import type { Paper } from "./types";

const USER_AGENT = "radar-pdf-reader/0.1";
/** A reader is waiting on the first open, so give up after this long and offer the link instead. */
const MAX_TOTAL_MS = 45_000;
/** Far above any paper's PDF; it keeps a wrong answer from filling the disk. */
const MAX_BYTES = 80 * 1024 * 1024;

export type ArxivPdfDeps = { fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; now?: () => number };

/**
 * Fetches a paper's PDF from arXiv, as polite as the import (one request per interval, back-off on 429 and 5xx), with a
 * time limit. Resolves to `undefined` when arXiv has no PDF for the paper; throws an ArxivError when it can't be fetched.
 */
export function createArxivPdfFetcher(deps: ArxivPdfDeps = {}) {
  const getBytes = createPoliteByteFetcher({
    ...deps,
    minRequestIntervalMs: IMPORT_CONFIG.minRequestIntervalMs,
    maxRetries: 2,
    backoffBaseMs: IMPORT_CONFIG.backoffBaseMs,
    maxTotalMs: MAX_TOTAL_MS,
    maxBytes: MAX_BYTES,
    userAgent: USER_AGENT,
    makeError: (m) => new ArxivError(`arXiv PDF ${m}`),
  });
  return async (paper: Pick<Paper, "id" | "pdfUrl">): Promise<Uint8Array | undefined> => {
    const bytes = await getBytes(pdfLink(paper));
    if (bytes && !isPdf(bytes)) throw new ArxivError("arXiv PDF request returned something that isn't a PDF");
    return bytes;
  };
}

/** Every PDF starts with "%PDF-". arXiv answers some missing files with an HTML page and status 200. */
export const isPdf = (bytes: Uint8Array): boolean => new TextDecoder().decode(bytes.subarray(0, 5)) === "%PDF-";
