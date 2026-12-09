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
];
