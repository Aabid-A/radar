export type Paper = {
  /** arXiv id without version, e.g. "2412.01234" or "cs/0501001". */
  id: string;
  title: string;
  authors: string[];
  abstract: string;
  categories: string[];
  publishedAt: string;
  updatedAt: string;
  absUrl: string;
  pdfUrl: string | null;
};
