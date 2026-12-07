import type { Paper } from "@/sources/arxiv/types";
import { MIGRATIONS } from "./migrations";
import { openPostgres } from "./postgres";
import { openSqlite } from "./sqlite";
import type { Db, Store } from "./types";

export type { Db, Store } from "./types";

export function createStore(db: Db, now: () => Date = () => new Date()): Store {
  return {
    async migrate() {
      await db.run("CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY)");
      const done = new Set((await db.query("SELECT id FROM schema_migrations")).map((r) => Number(r.id)));
      for (const m of MIGRATIONS) {
        if (done.has(m.id)) continue;
        await db.run(m.sql);
        await db.run("INSERT INTO schema_migrations (id) VALUES (?)", [m.id]);
      }
    },

    async savePapers(papers) {
      let added = 0;
      for (const p of papers) {
        added += await db.run(
          `INSERT INTO papers (id, title, authors, abstract, categories, published_at, updated_at, abs_url, pdf_url, imported_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO NOTHING`,
          [
            p.id,
            p.title,
            JSON.stringify(p.authors),
            p.abstract,
            JSON.stringify(p.categories),
            p.publishedAt,
            p.updatedAt,
            p.absUrl,
            p.pdfUrl,
            now().toISOString(),
          ],
        );
      }
      return { added, skipped: papers.length - added };
    },

    async listPapers() {
      const rows = await db.query("SELECT * FROM papers ORDER BY published_at DESC, id");
      return rows.map(
        (r): Paper => ({
          id: String(r.id),
          title: String(r.title),
          authors: JSON.parse(String(r.authors)) as string[],
          abstract: String(r.abstract),
          categories: JSON.parse(String(r.categories)) as string[],
          publishedAt: String(r.published_at),
          updatedAt: String(r.updated_at),
          absUrl: String(r.abs_url),
          pdfUrl: r.pdf_url === null ? null : String(r.pdf_url),
        }),
      );
    },

    close: () => db.close(),
  };
}

/** DATABASE_URL: `postgres://...` for Postgres, `sqlite:<path>` (or unset: `sqlite:radar.db`) for local SQLite. */
export function openStoreFromEnv(url = process.env.DATABASE_URL): Store {
  const target = url ?? "sqlite:radar.db";
  if (/^postgres(ql)?:\/\//.test(target)) return createStore(openPostgres(target));
  if (target.startsWith("sqlite:")) return createStore(openSqlite(target.slice("sqlite:".length)));
  throw new Error("DATABASE_URL must start with postgres://, postgresql:// or sqlite:");
}
