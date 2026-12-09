import type { Paper } from "@/sources/arxiv/types";
import type { LinkedRepo } from "@/sources/github/client";
import type { ReadingPath } from "@/learn/types";
import type { Citations } from "@/sources/openalex/client";

/** "enriched": the citation source knew the paper. "not_enriched": it did not (yet); retried on a later run. */
export type Enrichment = {
  paperId: string;
  status: "enriched" | "not_enriched";
  citations: Citations | null;
  repos: LinkedRepo[];
  attempts: number;
};

export type Db = {
  /** Run SQL written with `?` placeholders. Returns rows for SELECTs. */
  query(sql: string, params?: unknown[]): Promise<Record<string, unknown>[]>;
  /** Run a write; returns the number of rows changed. */
  run(sql: string, params?: unknown[]): Promise<number>;
  close(): Promise<void>;
};

export type Store = {
  migrate(): Promise<void>;
  /** Insert papers not already stored. Returns how many were new and how many already existed. */
  savePapers(papers: Paper[]): Promise<{ added: number; skipped: number }>;
  listPapers(): Promise<Paper[]>;
  /** Papers never enriched or marked not enriched, never-tried first. */
  listPapersToEnrich(limit: number): Promise<Paper[]>;
  /** Store the outcome of one enrichment attempt. A paper with no citations is kept and marked not enriched. */
  saveEnrichment(paperId: string, result: { citations: Citations | null; repos: LinkedRepo[] }): Promise<void>;
  getEnrichment(paperId: string): Promise<Enrichment | undefined>;
  /** A cached reading path for an item, if one was built. */
  getReadingPath(paperId: string): Promise<ReadingPath | undefined>;
  saveReadingPath(paperId: string, path: ReadingPath): Promise<void>;
  /** A cached reading path for an item, if one was built. */
  getReadingPath(paperId: string): Promise<ReadingPath | undefined>;
  saveReadingPath(paperId: string, path: ReadingPath): Promise<void>;
  close(): Promise<void>;
};
