import type { ReadingPath } from "@/learn/types";
import type { Paper } from "@/sources/arxiv/types";
import { MIGRATIONS } from "./migrations";
import { openPostgres } from "./postgres";
import { openSqlite } from "./sqlite";
import type { Briefing, Db, Enrichment, Item, Judged, RankedItem, Store } from "./types";

export type { Db, Store } from "./types";

function toPaper(r: Record<string, unknown>): Paper {
  return {
    id: String(r.id),
    title: String(r.title),
    authors: JSON.parse(String(r.authors)) as string[],
    abstract: String(r.abstract),
    categories: JSON.parse(String(r.categories)) as string[],
    publishedAt: String(r.published_at),
    updatedAt: String(r.updated_at),
    absUrl: String(r.abs_url),
    pdfUrl: r.pdf_url === null ? null : String(r.pdf_url),
  };
}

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
      return (await db.query("SELECT * FROM papers ORDER BY published_at DESC, id")).map(toPaper);
    },

    async listPapersToEnrich(limit) {
      const rows = await db.query(
        `SELECT p.* FROM papers p LEFT JOIN paper_enrichment e ON e.paper_id = p.id
         WHERE e.paper_id IS NULL OR e.status = 'not_enriched'
         ORDER BY e.attempts IS NOT NULL, e.last_attempt_at, p.published_at DESC, p.id
         LIMIT ?`,
        [limit],
      );
      return rows.map(toPaper);
    },

    async saveEnrichment(paperId, { citations, repos }) {
      const status = citations ? "enriched" : "not_enriched";
      const changed = await db.run(
        `UPDATE paper_enrichment SET status = ?, citation_count = ?, cited = ?, citing = ?,
           attempts = attempts + 1, last_attempt_at = ? WHERE paper_id = ?`,
        [status, citations?.citationCount ?? null, JSON.stringify(citations?.cited ?? []), JSON.stringify(citations?.citing ?? []), now().toISOString(), paperId],
      );
      if (changed === 0) {
        await db.run(
          `INSERT INTO paper_enrichment (paper_id, status, citation_count, cited, citing, attempts, last_attempt_at)
           VALUES (?, ?, ?, ?, ?, 1, ?)`,
          [paperId, status, citations?.citationCount ?? null, JSON.stringify(citations?.cited ?? []), JSON.stringify(citations?.citing ?? []), now().toISOString()],
        );
      }
      for (const r of repos) {
        const updated = await db.run(
          "UPDATE paper_repos SET stars = ?, pushed_at = ? WHERE paper_id = ? AND full_name = ?",
          [r.stars, r.pushedAt, paperId, r.fullName],
        );
        if (updated === 0) {
          await db.run("INSERT INTO paper_repos (paper_id, full_name, stars, pushed_at) VALUES (?, ?, ?, ?)", [
            paperId,
            r.fullName,
            r.stars,
            r.pushedAt,
          ]);
        }
      }
    },

    async getEnrichment(paperId) {
      const [row] = await db.query("SELECT * FROM paper_enrichment WHERE paper_id = ?", [paperId]);
      if (!row) return undefined;
      const repos = await db.query("SELECT * FROM paper_repos WHERE paper_id = ? ORDER BY stars DESC, full_name", [paperId]);
      return {
        paperId,
        status: row.status as Enrichment["status"],
        citations:
          row.citation_count === null
            ? null
            : {
                citationCount: Number(row.citation_count),
                cited: JSON.parse(String(row.cited)) as string[],
                citing: JSON.parse(String(row.citing)) as string[],
              },
        repos: repos.map((r) => ({ fullName: String(r.full_name), stars: Number(r.stars), pushedAt: String(r.pushed_at) })),
        attempts: Number(row.attempts),
      };
    },

    async saveScores(paperId, j) {
      await db.run("DELETE FROM paper_scores WHERE paper_id = ?", [paperId]);
      await db.run(
        `INSERT INTO paper_scores (paper_id, opportunity, opportunity_reason, commercial, commercial_reason,
           difficulty, difficulty_reason, barriers, barriers_reason, judged_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [paperId, j.opportunity, j.opportunityReason, j.commercial, j.commercialReason, j.difficulty, j.difficultyReason, j.barriers, j.barriersReason, now().toISOString()],
      );
    },

    async listPapersToJudge(limit) {
      const rows = await db.query(
        `SELECT p.* FROM papers p LEFT JOIN paper_scores s ON s.paper_id = p.id
         WHERE s.paper_id IS NULL ORDER BY p.published_at DESC, p.id LIMIT ?`,
        [limit],
      );
      return rows.map(toPaper);
    },

    async listItems() {
      const rows = await db.query(
        `SELECT p.*, s.opportunity, s.opportunity_reason, s.commercial, s.commercial_reason, s.difficulty,
           s.difficulty_reason, s.barriers, s.barriers_reason, e.citation_count
         FROM papers p JOIN paper_scores s ON s.paper_id = p.id
         LEFT JOIN paper_enrichment e ON e.paper_id = p.id
         ORDER BY p.published_at DESC, p.id`,
      );
      const items: Item[] = [];
      for (const r of rows) {
        const paper = toPaper(r);
        const repos = await db.query("SELECT * FROM paper_repos WHERE paper_id = ? ORDER BY stars DESC, full_name", [paper.id]);
        const judged: Judged = {
          opportunity: Number(r.opportunity),
          opportunityReason: String(r.opportunity_reason),
          commercial: Number(r.commercial),
          commercialReason: String(r.commercial_reason),
          difficulty: Number(r.difficulty),
          difficultyReason: String(r.difficulty_reason),
          barriers: Number(r.barriers),
          barriersReason: String(r.barriers_reason),
        };
        items.push({
          paper,
          judged,
          citationCount: r.citation_count === null ? null : Number(r.citation_count),
          repos: repos.map((x) => ({ fullName: String(x.full_name), stars: Number(x.stars), pushedAt: String(x.pushed_at) })),
        });
      }
      return items;
    },

    async publishBriefing(industry, week, items: RankedItem[]) {
      const added = await db.run(
        "INSERT INTO briefings (industry, week, items, published_at) VALUES (?, ?, ?, ?) ON CONFLICT (industry, week) DO NOTHING",
        [industry, week, JSON.stringify(items), now().toISOString()],
      );
      return added > 0;
    },

    async getBriefing(industry, week): Promise<Briefing | undefined> {
      const [r] = await db.query("SELECT * FROM briefings WHERE industry = ? AND week = ?", [industry, week]);
      if (!r) return undefined;
      return { industry, week, items: JSON.parse(String(r.items)) as RankedItem[], publishedAt: String(r.published_at) };
    },

    async listBriefingWeeks(industry) {
      return (await db.query("SELECT week FROM briefings WHERE industry = ? ORDER BY week DESC", [industry])).map((r) => String(r.week));
    },

    async getReadingPath(paperId) {
      const [row] = await db.query("SELECT steps FROM reading_paths WHERE paper_id = ?", [paperId]);
      return row ? (JSON.parse(String(row.steps)) as ReadingPath) : undefined;
    },

    async saveReadingPath(paperId, path) {
      await db.run(
        "INSERT INTO reading_paths (paper_id, steps, created_at) VALUES (?, ?, ?) ON CONFLICT (paper_id) DO NOTHING",
        [paperId, JSON.stringify(path), now().toISOString()],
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
