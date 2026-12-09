// Plain SQL that both Postgres and SQLite accept. Append new migrations; never edit old ones.
// Lists (authors, categories) are JSON text so the two databases behave the same.
export const MIGRATIONS: { id: number; sql: string }[] = [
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
    sql: `CREATE UNIQUE INDEX feedback_anon_unique ON feedback (anon_id, paper_id, kind) WHERE anon_id IS NOT NULL`,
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
];
