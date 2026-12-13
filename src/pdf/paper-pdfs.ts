import { join } from "node:path";
import { DATA_DIR } from "@/local/update-runs";
import { createArxivPdfFetcher } from "@/sources/arxiv/pdf";
import { createPdfFiles } from "./pdf-files";

/** Where the laptop keeps papers' PDFs: under the git-ignored data folder, beside the database (ADR 0012). */
export const PDF_DIR = join(DATA_DIR, "pdfs");

/** The site's one store of PDFs: one fetcher, so every reader shares arXiv's rate limit and in-flight fetches. */
export const paperPdfs = createPdfFiles({
  dir: PDF_DIR,
  fetchPdf: createArxivPdfFetcher(),
  onError: (paperId, error) => console.warn(`Couldn't fetch or keep the PDF of ${paperId}: ${error instanceof Error ? error.message : String(error)}`),
});
