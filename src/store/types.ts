import type { Paper } from "@/sources/arxiv/types";
import type { LinkedRepo } from "@/sources/github/client";
import type { ReadingPath } from "@/learn/types";
import type { Citations } from "@/sources/openalex/client";

/**
 * The judge's four scores (1-5), each with a reason. Kept here so the store needn't import the judge.
 * src/judge/judge.ts still declares the same type; see the follow-up issue to make it import this one.
 */
export type Judged = {
  opportunity: number;
  opportunityReason: string;
  commercial: number;
  commercialReason: string;
  difficulty: number;
  difficultyReason: string;
  barriers: number;
  barriersReason: string;
};
/** "enriched": the citation source knew the paper. "not_enriched": it did not (yet); retried on a later run. */
export type Enrichment = {
  paperId: string;
  status: "enriched" | "not_enriched";
  citations: Citations | null;
  repos: LinkedRepo[];
  attempts: number;
};

/** A paper as it appears in a briefing: the paper plus its scores, reasons and enrichment. */
export type Item = {
  paper: Paper;
  judged: Judged;
  citationCount: number | null;
  repos: LinkedRepo[];
};

export type RankedItem = Item & { rank: number; combined: number };

export type Briefing = { industry: string; week: string; items: RankedItem[]; publishedAt: string };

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
  /** Store (or replace) the judge's scores and reasons for a paper. */
  saveScores(paperId: string, judged: Judged): Promise<void>;
  /** Papers the judge has not scored yet, newest first. */
  listPapersToJudge(limit: number): Promise<Paper[]>;
  /** Every scored paper as an item, with its enrichment. */
  listItems(): Promise<Item[]>;
  /** Store a briefing unless one exists for that industry and week. Returns false if it already existed. */
  publishBriefing(industry: string, week: string, items: RankedItem[]): Promise<boolean>;
  getBriefing(industry: string, week: string): Promise<Briefing | undefined>;
  /** Weeks with a published briefing for an industry, newest first. */
  listBriefingWeeks(industry: string): Promise<string[]>;
  /** A cached reading path for an item, if one was built. */
  getReadingPath(paperId: string): Promise<ReadingPath | undefined>;
  saveReadingPath(paperId: string, path: ReadingPath): Promise<void>;
  close(): Promise<void>;
};
