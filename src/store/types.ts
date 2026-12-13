import type { Paper } from "@/sources/arxiv/types";
import type { LinkedRepo } from "@/sources/github/client";
import type { Breakdown, ReadingPath, StoredBreakdown } from "@/learn/types";
import type { Citations } from "@/sources/openalex/client";
import type { Mark, MarksChange } from "@/pdf/marks";

/**
 * The highest score of a scale: the judge scores 1-10 (ADR 0013); papers judged before it are 1-5 until
 * judged again. Scores on different scales are never compared as they are: see src/rank/scale.ts.
 */
export type ScoreScale = 5 | 10;

/**
 * The judge's four scores, each with a reason, and the scale they are on. Declared here so the store
 * needn't import the judge; src/judge/judge.ts re-exports it.
 */
export type Judged = {
  scale: ScoreScale;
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

/**
 * A paper as it appears in a briefing: the paper plus its scores, reasons and enrichment. `judgedAt` (ISO
 * time) comes with items read from the store; briefings published before it was added don't have it.
 */
export type Item = {
  paper: Paper;
  judged: Judged;
  citationCount: number | null;
  repos: LinkedRepo[];
  judgedAt?: string;
};

export type RankedItem = Item & { rank: number; combined: number };

/**
 * The visits table key the Today page recorded its visits under until ADR 0010. Nothing writes it now, but stored
 * rows stay, so industry visits must skip it.
 */
export const TODAY_VISIT_KEY = "today";

/**
 * One owner's views of one industry's top list (see src/rank/visits.ts). `seenBefore` is when the visit
 * before the current one last viewed the list (null during a first visit); `lastSeen` is the latest view.
 */
export type Visit = { seenBefore: string | null; lastSeen: string };

/**
 * The anonymous id of the one reader of a personal Radar: every browser and device is this reader (#94).
 * Browsers get random UUIDs, so only a hand-set cookie could carry this value: hosted mode treats such a
 * cookie as none, and it is never claimed by a signed-in reader.
 */
export const PERSONAL_ANON_ID = "personal";

/** Where a saved paper stands for the reader. "dropped" is not a dislike: it just stops counting as a like. */
export const SAVED_STATUSES = ["exploring", "building", "dropped"] as const;
/** The longest note kept on a saved paper; anything past it is cut. */
export const MAX_NOTE_LENGTH = 2000;
export type SavedStatus = (typeof SAVED_STATUSES)[number];

/** Whose feedback, marks and review questions these are: an anonymous browser, or a signed-in reader. */
export type Owner = { anonId: string } | { readerId: string };

/**
 * Where one review question stands for an owner (src/learn/review.ts): the paper, the question's place in its
 * breakdown's list, how many times in a row it was got, the day it is due again (YYYY-MM-DD) and when it was last answered.
 */
export type ReviewCard = { paperId: string; question: number; step: number; due: string; reviewedAt: string };

/** A saved paper with the reader's note and status. */
export type Saved = { paper: Paper; note: string; status: SavedStatus; savedAt: string };

/** `items` is the official top 10. `candidates` are the next ranked items (empty for older briefings), kept so a reader's own weights can pick from them. */
export type Briefing = { industry: string; week: string; items: RankedItem[]; candidates: RankedItem[]; publishedAt: string };

export type Reader = { id: string; email: string; industries: string[]; unsubscribed: boolean };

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
  hasPaper(id: string): Promise<boolean>;
  listPapers(): Promise<Paper[]>;
  /** Papers never enriched or marked not enriched, never-tried first; with `categories`, only papers in at least one of them. */
  listPapersToEnrich(limit: number, categories?: readonly string[]): Promise<Paper[]>;
  /** Store the outcome of one enrichment attempt. A paper with no citations is kept and marked not enriched. */
  saveEnrichment(paperId: string, result: { citations: Citations | null; repos: LinkedRepo[] }): Promise<void>;
  getEnrichment(paperId: string): Promise<Enrichment | undefined>;
  /** Store (or replace) the judge's scores and reasons for a paper, judged now. */
  saveScores(paperId: string, judged: Judged): Promise<void>;
  /**
   * Replace a judged paper's scores with ones from judging it again, keeping when it was first judged, so
   * Today doesn't count it as new. Returns false (and stores nothing) when the paper has no scores.
   */
  saveRejudged(paperId: string, judged: Judged): Promise<boolean>;
  /** Judged papers whose scores are on a scale below `scale`, newest first; with `categories`, only papers in at least one of them. */
  listPapersToRejudge(scale: ScoreScale, limit: number, categories?: readonly string[]): Promise<Paper[]>;
  /** How many papers `listPapersToRejudge` would give without a limit. */
  countPapersToRejudge(scale: ScoreScale, categories?: readonly string[]): Promise<number>;
  /** Unjudged papers, newest first; with `categories`, only papers in at least one of them. */
  listPapersToJudge(limit: number, categories?: readonly string[]): Promise<Paper[]>;
  /** How many papers `listPapersToJudge` would give without a limit. */
  countPapersToJudge(categories?: readonly string[]): Promise<number>;
  /** Store (or replace) a paper's meaning vector, made by the embedding model `model` names (ADR 0011). */
  saveVector(paperId: string, model: string, vector: readonly number[]): Promise<void>;
  /** Judged papers with no meaning vector from `model` (none yet, or one from another model), newest first. */
  listPapersToEmbed(model: string, limit: number): Promise<Paper[]>;
  /** How many papers `listPapersToEmbed` would give without a limit. */
  countPapersToEmbed(model: string): Promise<number>;
  /**
   * Meaning vectors made by `model`, by paper id, read in one query; with `paperIds`, only those papers.
   * Vectors from any other model are left out, so an old vector is never compared with a new one.
   */
  listVectors(model: string, paperIds?: readonly string[]): Promise<Map<string, Float32Array>>;
  /** Judged papers, newest first; optionally only those in `categories`, published on or after `since` (ISO date), or the one paper `paperId`. */
  listItems(filter?: { categories?: readonly string[]; since?: string; judgedAfter?: string; paperId?: string }): Promise<Item[]>;
  /** When the most recently judged paper was judged (ISO), or undefined before the first is judged. */
  latestJudgedAt(): Promise<string | undefined>;
  /** Store a briefing unless one exists for that industry and week. Returns false if it already existed. */
  publishBriefing(industry: string, week: string, items: RankedItem[], candidates?: RankedItem[]): Promise<boolean>;
  getBriefing(industry: string, week: string): Promise<Briefing | undefined>;
  /** Weeks with a published briefing for an industry, newest first. */
  listBriefingWeeks(industry: string): Promise<string[]>;
  /** A cached reading path for an item, if one was built. */
  getReadingPath(paperId: string): Promise<ReadingPath | undefined>;
  saveReadingPath(paperId: string, path: ReadingPath): Promise<void>;
  /** A paper's breakdown, if one was made (ADR 0014). */
  getBreakdown(paperId: string): Promise<StoredBreakdown | undefined>;
  /** Keep a paper's breakdown. One is made once: if the paper has one already, that one stays and this returns false. */
  saveBreakdown(paperId: string, breakdown: Breakdown, pages: number): Promise<boolean>;
  /** Ids of the papers that have a breakdown. */
  listBreakdownIds(): Promise<Set<string>>;
  /** Count one more time the model's answers for a paper's breakdown failed the check, whoever asked; returns the count. */
  recordBreakdownFailure(paperId: string): Promise<number>;
  /** How many times each paper's breakdown failed the check, by paper id; papers that never failed are absent. */
  listBreakdownFailures(): Promise<Map<string, number>>;
  /** How many times one paper's breakdown failed the check; 0 if it never did. */
  getBreakdownFailures(paperId: string): Promise<number>;
  /** Keep that arXiv has no PDF for the paper (or it isn't arXiv's), found when its breakdown was tried. */
  recordNoPdf(paperId: string): Promise<void>;
  /** Whether a breakdown try found no PDF for the paper. */
  hasNoPdf(paperId: string): Promise<boolean>;
  /** Note that this owner opened a paper in the reader. The first opening is kept; repeating it changes nothing. */
  recordOpening(owner: Owner, paperId: string): Promise<void>;
  /** The papers this owner has opened in the reader, each with when it was first opened (ISO). */
  listOpenings(owner: Owner): Promise<Map<string, string>>;
  /** Where each review question this owner has answered stands. Questions never answered have no card. */
  listReviewCards(owner: Owner): Promise<ReviewCard[]>;
  /** Keep a review question's card, replacing the one stored for that paper and question. */
  saveReviewCard(owner: Owner, card: ReviewCard): Promise<void>;
  /** The reader with this email, created with no industries if new. */
  upsertReader(email: string): Promise<Reader>;
  getReader(id: string): Promise<Reader | undefined>;
  /** Replace a reader's industries. Choosing any industry also turns the email back on. */
  setIndustries(readerId: string, industries: string[]): Promise<void>;
  /** Remove these industries from the reader's stored choice, keeping everything else (including an unsubscribe) as stored now. */
  dropIndustries(readerId: string, drop: readonly string[]): Promise<void>;
  unsubscribe(readerId: string): Promise<void>;
  /** Readers who should get this week's email: subscribed, with industries, not yet sent. */
  listReadersToEmail(week: string): Promise<Reader[]>;
  markEmailed(readerId: string, week: string): Promise<void>;
  /** Store the hash of a login token (hash of a random token, never the token itself). */
  saveLoginToken(tokenHash: string, email: string, expiresAt: Date): Promise<void>;
  /** Use a login token once. Returns the email it was made for, or undefined if unknown, used or expired. */
  consumeLoginToken(tokenHash: string): Promise<string | undefined>;
  saveSession(tokenHash: string, readerId: string, expiresAt: Date): Promise<void>;
  /** The reader for a live session. */
  getSessionReader(tokenHash: string): Promise<Reader | undefined>;
  deleteSession(tokenHash: string): Promise<void>;
  /** End every session a reader has. */
  deleteReaderSessions(readerId: string): Promise<void>;
  /** Record "thumbs_up", "thumbs_down" or "save" for an anonymous browser or a reader. A new thumb replaces the other thumb; repeating a call changes nothing. */
  saveFeedback(owner: { anonId: string } | { readerId: string }, paperId: string, kind: string): Promise<void>;
  removeFeedback(owner: { anonId: string } | { readerId: string }, paperId: string, kind: string): Promise<void>;
  /** Net thumbs (up minus down, over signed-in readers; anonymous browsers don't count) per paper. Papers with no thumbs are absent. */
  feedbackTotals(): Promise<Map<string, number>>;
  /** Everything an owner has given. */
  listFeedback(owner: { anonId: string } | { readerId: string }): Promise<{ paperId: string; kind: string }[]>;
  /** Ids of the papers this owner gave a thumbs-down after `since` (ISO). */
  thumbsDownSince(owner: { anonId: string } | { readerId: string }, since: string): Promise<string[]>;
  /** The papers an owner liked (thumbs up or saved) and disliked (thumbs down; it beats a save), each once, for personal ranking (ADR 0006). */
  listTaste(owner: { anonId: string } | { readerId: string }): Promise<{ liked: Paper[]; disliked: Paper[] }>;
  /**
   * Of `paperIds`, papers this owner just marked Not for me, the ones listTaste counted as liked before the
   * press: the saved ones, dropped or not. A paper liked only by a thumbs-up isn't among them (see index.ts).
   */
  likedBeforeHiding(owner: { anonId: string } | { readerId: string }, paperIds: readonly string[]): Promise<Paper[]>;
  /** Hide a paper from this owner's lists ("Not for me"). Repeating it changes nothing. */
  hideItem(owner: { anonId: string } | { readerId: string }, paperId: string): Promise<void>;
  /** Show a hidden paper again. */
  unhideItem(owner: { anonId: string } | { readerId: string }, paperId: string): Promise<void>;
  /** Ids of the papers this owner hid; with `since` (ISO), only those hidden after it. */
  listHidden(owner: { anonId: string } | { readerId: string }, since?: string): Promise<string[]>;
  /** Move an anonymous browser's feedback to a reader. Returns how many rows moved. */
  claimAnonymousFeedback(anonId: string, readerId: string): Promise<number>;
  /** Add an address to the waitlist (already lower-cased). Returns false if it was already there. */
  addToWaitlist(email: string): Promise<boolean>;
  /** This owner's visit records, by industry. */
  listVisits(owner: { anonId: string } | { readerId: string }): Promise<Map<string, Visit>>;
  /** This owner's saved papers, most recently saved first, with notes and status. */
  listSaved(owner: { anonId: string } | { readerId: string }): Promise<Saved[]>;
  /** Sets the note and/or status of a paper the owner has saved; false (and nothing kept) if it isn't saved. */
  updateSaved(owner: { anonId: string } | { readerId: string }, paperId: string, change: { note?: string; status?: SavedStatus }): Promise<boolean>;
  saveVisit(owner: { anonId: string } | { readerId: string }, industry: string, visit: Visit): Promise<void>;
  /** This owner's stored mix ("x,y", as in a `?mix=` link), if they keep one on the server. */
  getMix(owner: { anonId: string } | { readerId: string }): Promise<string | undefined>;
  /** Keep this owner's mix; undefined forgets it (back to the official ranking). */
  saveMix(owner: { anonId: string } | { readerId: string }, mix: string | undefined): Promise<void>;
  /** This owner's marks on a paper's PDF, by page, then by id (the reader makes ids that sort in the order the marks were made). */
  listMarks(owner: { anonId: string } | { readerId: string }, paperId: string): Promise<Mark[]>;
  /** Apply a change to this owner's marks on a paper: removes first, then adds (an added id replaces the stored mark). */
  saveMarks(owner: { anonId: string } | { readerId: string }, paperId: string, change: MarksChange): Promise<void>;
  /**
   * Count one attempt against `key` and return the attempts so far, this one included.
   * Atomic, so concurrent callers each get a different number. The count lives until `expiresAt`.
   */
  countAttempt(key: string, expiresAt: Date): Promise<number>;
  close(): Promise<void>;
};
