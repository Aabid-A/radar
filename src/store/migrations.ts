import { mergeAnonymousReaders } from "./one-reader";
import type { Db } from "./types";

// Plain SQL that both Postgres and SQLite accept. Append new migrations; never edit old ones.
// Lists (authors, categories) are JSON text so the two databases behave the same.
// `run` is a data step written in code, run after `sql`. A `personalOnly` migration runs only when a
// personal Radar migrates; elsewhere it is skipped and not recorded, so a personal Radar still runs it later.
export type Migration = { id: number; sql: string | string[]; run?: (db: Db) => Promise<void>; personalOnly?: true };

export const MIGRATIONS: Migration[] = [
  {
    id: 1,
    sql: `CREATE TABLE papers (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      authors TEXT NOT NULL,
      abstract TEXT NOT NULL,
      categories TEXT NOT NULL,
      published_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      abs_url TEXT NOT NULL,
      pdf_url TEXT,
      imported_at TEXT NOT NULL
    )`,
  },
  {
    id: 2,
    sql: `CREATE TABLE paper_enrichment (
      paper_id TEXT PRIMARY KEY REFERENCES papers (id),
      status TEXT NOT NULL,
      citation_count INTEGER,
      cited TEXT NOT NULL,
      citing TEXT NOT NULL,
      attempts INTEGER NOT NULL,
      last_attempt_at TEXT NOT NULL
    )`,
  },
  {
    id: 3,
    sql: `CREATE TABLE paper_repos (
      paper_id TEXT NOT NULL REFERENCES papers (id),
      full_name TEXT NOT NULL,
      stars INTEGER NOT NULL,
      pushed_at TEXT NOT NULL,
      PRIMARY KEY (paper_id, full_name)
    )`,
  },
  {
    id: 4,
    sql: `CREATE TABLE reading_paths (
      paper_id TEXT PRIMARY KEY REFERENCES papers (id),
      steps TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
  },
  {
    id: 5,
    sql: `CREATE TABLE paper_scores (
      paper_id TEXT PRIMARY KEY REFERENCES papers (id),
      opportunity INTEGER NOT NULL,
      opportunity_reason TEXT NOT NULL,
      commercial INTEGER NOT NULL,
      commercial_reason TEXT NOT NULL,
      difficulty INTEGER NOT NULL,
      difficulty_reason TEXT NOT NULL,
      barriers INTEGER NOT NULL,
      barriers_reason TEXT NOT NULL,
      judged_at TEXT NOT NULL
    )`,
  },
  {
    id: 6,
    // One row per published briefing. `items` is a frozen JSON snapshot, so later
    // re-scoring or new enrichment never changes a briefing that was published.
    sql: `CREATE TABLE briefings (
      industry TEXT NOT NULL,
      week TEXT NOT NULL,
      items TEXT NOT NULL,
      published_at TEXT NOT NULL,
      PRIMARY KEY (industry, week)
    )`,
  },
  {
    id: 7,
    // Readers sign in by email only; no passwords. `industries` is a JSON list.
    sql: `CREATE TABLE readers (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      industries TEXT NOT NULL,
      unsubscribed_at TEXT,
      created_at TEXT NOT NULL
    )`,
  },
  {
    id: 8,
    // Only hashes of tokens are stored, so a copy of the database cannot be used to sign in.
    sql: `CREATE TABLE login_tokens (
      token_hash TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT
    )`,
  },
  {
    id: 9,
    sql: `CREATE TABLE sessions (
      token_hash TEXT PRIMARY KEY,
      reader_id TEXT NOT NULL REFERENCES readers (id),
      expires_at TEXT NOT NULL
    )`,
  },
  {
    id: 10,
    // A reader's thumbs and saves. Before sign-in a row belongs to an anonymous browser id;
    // signing in moves it to the reader.
    sql: `CREATE TABLE feedback (
      paper_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      anon_id TEXT,
      reader_id TEXT REFERENCES readers (id),
      created_at TEXT NOT NULL
    )`,
  },
  {
    id: 11,
    sql: `CREATE TABLE email_sends (
      reader_id TEXT NOT NULL REFERENCES readers (id),
      week TEXT NOT NULL,
      sent_at TEXT NOT NULL,
      PRIMARY KEY (reader_id, week)
    )`,
  },
  {
    id: 12,
    // One row per owner, paper and kind, so a double-click cannot count twice.
    // Collapse existing duplicates first (keeping the earliest) so the index can be built.
    // Only rows in a duplicated (anon_id, paper_id, kind) group are touched, so a failure
    // part-way (there is no transaction) cannot lose other rows. A no-op without duplicates.
    sql: [
      `DROP TABLE IF EXISTS feedback_dedup`,
      `CREATE TABLE feedback_dedup AS
        SELECT paper_id, kind, anon_id, MIN(reader_id) AS reader_id, MIN(created_at) AS created_at
        FROM feedback WHERE anon_id IS NOT NULL GROUP BY paper_id, kind, anon_id HAVING COUNT(*) > 1`,
      `DELETE FROM feedback WHERE anon_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM feedback_dedup d
        WHERE d.anon_id = feedback.anon_id AND d.paper_id = feedback.paper_id AND d.kind = feedback.kind)`,
      `INSERT INTO feedback (paper_id, kind, anon_id, reader_id, created_at)
        SELECT paper_id, kind, anon_id, reader_id, created_at FROM feedback_dedup`,
      `DROP TABLE feedback_dedup`,
      `CREATE UNIQUE INDEX feedback_anon_unique ON feedback (anon_id, paper_id, kind) WHERE anon_id IS NOT NULL`,
    ],
  },
  {
    id: 13,
    sql: `CREATE UNIQUE INDEX feedback_reader_unique ON feedback (reader_id, paper_id, kind) WHERE reader_id IS NOT NULL`,
  },
  {
    id: 14,
    // Early readers who asked to be told when Radar opens. One row per address.
    sql: `CREATE TABLE waitlist (
      email TEXT PRIMARY KEY,
      created_at TEXT NOT NULL
    )`,
  },
  {
    id: 15,
    // Before the one-thumb indexes: a race could leave both thumbs on a paper. Keep the thumbs up.
    sql: `DELETE FROM feedback WHERE kind = 'thumbs_down' AND EXISTS (
      SELECT 1 FROM feedback u WHERE u.kind = 'thumbs_up' AND u.paper_id = feedback.paper_id
        AND (u.reader_id = feedback.reader_id OR (u.reader_id IS NULL AND feedback.reader_id IS NULL AND u.anon_id = feedback.anon_id)))`,
  },
  {
    id: 16,
    // One thumb per owner and paper, enforced by the database so concurrent clicks cannot leave both.
    sql: `CREATE UNIQUE INDEX feedback_reader_thumb ON feedback (reader_id, paper_id) WHERE reader_id IS NOT NULL AND kind IN ('thumbs_up', 'thumbs_down')`,
  },
  {
    id: 17,
    sql: `CREATE UNIQUE INDEX feedback_anon_thumb ON feedback (anon_id, paper_id) WHERE anon_id IS NOT NULL AND kind IN ('thumbs_up', 'thumbs_down')`,
  },
  {
    id: 18,
    // Attempt counters for rate caps, one row per key and time window. Incremented in one
    // statement so concurrent requests can't all read the same count.
    sql: `CREATE TABLE rate_counts (
      key TEXT PRIMARY KEY,
      n INTEGER NOT NULL,
      expires_at TEXT NOT NULL
    )`,
  },
  {
    id: 19,
    // The next candidates frozen with a briefing (ADR 0004). Briefings published before this have none.
    sql: `ALTER TABLE briefings ADD COLUMN candidates TEXT NOT NULL DEFAULT '[]'`,
  },
  {
    id: 20,
    // When each browser (owner "anon:<id>") or signed-in reader ("reader:<id>") viewed an industry's
    // top list, to mark what's new since their last visit (src/rank/visits.ts).
    sql: `CREATE TABLE visits (
      owner TEXT NOT NULL,
      industry TEXT NOT NULL,
      seen_before TEXT,
      last_seen TEXT NOT NULL,
      PRIMARY KEY (owner, industry)
    )`,
  },
  {
    id: 21,
    // A saved paper's note and status (exploring, building, dropped), per owner as in visits.
    // Only saved papers have a row; unsaving deletes it.
    sql: `CREATE TABLE saved_notes (
      owner TEXT NOT NULL,
      paper_id TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'exploring',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (owner, paper_id)
    )`,
  },
  {
    id: 22,
    // Papers a reader marked "Not for me", per owner as in visits. Kept apart from feedback so the
    // feedback table keeps its shape; the matching thumbs-down lives in feedback.
    sql: `CREATE TABLE hidden_items (
      owner TEXT NOT NULL,
      paper_id TEXT NOT NULL,
      hidden_at TEXT NOT NULL,
      PRIMARY KEY (owner, paper_id)
    )`,
  },
  {
    id: 23,
    // A reader's mix, kept on the server in personal mode so every device ranks the same (#94).
    // Owner keys as in visits. The official mix has no row.
    sql: `CREATE TABLE reader_mixes (
      owner TEXT PRIMARY KEY,
      mix TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  },
  {
    id: 24,
    // Personal mode has one reader on every device (#94): fold every browser's anonymous feedback,
    // notes, hidden items and visits into that reader. See one-reader.ts.
    sql: [],
    run: mergeAnonymousReaders,
    personalOnly: true,
  },
  {
    id: 25,
    // A judged paper's meaning vector (ADR 0011): one per paper, replaced when the embedding model
    // changes. `model` names model and size; `vector` is base64 of little-endian 32-bit floats.
    sql: `CREATE TABLE paper_vectors (
      paper_id TEXT PRIMARY KEY REFERENCES papers (id),
      model TEXT NOT NULL,
      vector TEXT NOT NULL,
      embedded_at TEXT NOT NULL
    )`,
  },
  {
    id: 26,
    // Marks on a paper's PDF (src/pdf/marks.ts), per owner as in visits, kept per paper and page in page
    // coordinates. `data` holds the rest of the mark as JSON, by kind. See ADR 0012.
    sql: [
      `CREATE TABLE marks (
        owner TEXT NOT NULL,
        paper_id TEXT NOT NULL,
        id TEXT NOT NULL,
        page INTEGER NOT NULL,
        kind TEXT NOT NULL,
        data TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (owner, paper_id, id)
      )`,
      "CREATE INDEX marks_by_page ON marks (owner, paper_id, page)",
    ],
  },
  {
    id: 27,
    // The scale a paper's scores are on (ADR 0013): 10 for the 1-10 judge, 5 for papers judged before it,
    // which every row stored until now was.
    sql: "ALTER TABLE paper_scores ADD COLUMN scale INTEGER NOT NULL DEFAULT 5",
  },
  {
    id: 28,
    // A judged paper's breakdown (ADR 0014): made once from its PDF and kept. `breakdown` is the JSON of
    // src/learn/types.ts's Breakdown; `pages` is how many pages the PDF had when it was made.
    sql: `CREATE TABLE breakdowns (
      paper_id TEXT PRIMARY KEY REFERENCES papers (id),
      breakdown TEXT NOT NULL,
      pages INTEGER NOT NULL,
      made_at TEXT NOT NULL
    )`,
  },
  {
    id: 29,
    // Times a paper's breakdown answers failed the check, whoever asked (ADR 0014). After BREAKDOWN_CONFIG.maxFailures the
    // update leaves the paper alone, so one paper the model can't explain doesn't spend quota every morning.
    sql: `CREATE TABLE breakdown_failures (
      paper_id TEXT PRIMARY KEY REFERENCES papers (id),
      failures INTEGER NOT NULL,
      last_failed_at TEXT NOT NULL
    )`,
  },
  {
    id: 30,
    // Review questions on Today (src/learn/review.ts). `paper_openings` keeps when an owner first opened a paper in
    // the reader; papers with marks were opened, so they are filled in from their marks. Marks keep only `updated_at`,
    // so that date is approximate: the earliest mark still kept, which is later than the real opening when the first
    // mark was edited or erased. Review questions then start a little late, never early. `review_cards` keeps where each
    // question of a paper's breakdown stands: `question` is its place in the breakdown's list, `step` how many times
    // in a row it was got, `due` the day (YYYY-MM-DD, the Mac's calendar) it comes back on.
    sql: [
      `CREATE TABLE paper_openings (
        owner TEXT NOT NULL,
        paper_id TEXT NOT NULL,
        opened_at TEXT NOT NULL,
        PRIMARY KEY (owner, paper_id)
      )`,
      "INSERT INTO paper_openings (owner, paper_id, opened_at) SELECT owner, paper_id, MIN(updated_at) FROM marks GROUP BY owner, paper_id",
      `CREATE TABLE review_cards (
        owner TEXT NOT NULL,
        paper_id TEXT NOT NULL,
        question INTEGER NOT NULL,
        step INTEGER NOT NULL,
        due TEXT NOT NULL,
        reviewed_at TEXT NOT NULL,
        PRIMARY KEY (owner, paper_id, question)
      )`,
    ],
  },
  {
    id: 31,
    // Papers arXiv has no PDF for, or that aren't arXiv's, found when a breakdown was tried (ADR 0014). Kept so the paper
    // page knows after a restart that no breakdown is coming. 31, not 30: #169 takes 30, and ids needn't be in a row.
    sql: `CREATE TABLE papers_without_pdf (
      paper_id TEXT PRIMARY KEY REFERENCES papers (id),
      found_at TEXT NOT NULL
    )`,
  },
];
