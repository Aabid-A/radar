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
];
