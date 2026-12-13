import { randomUUID } from "node:crypto";
import type { Breakdown, ReadingPath } from "@/learn/types";
import type { Paper } from "@/sources/arxiv/types";
import { isPersonal } from "@/config/mode";
import { parseMark, type Mark } from "@/pdf/marks";
import { MIGRATIONS } from "./migrations";
import { openPostgres } from "./postgres";
import { openSqlite } from "./sqlite";
import { PERSONAL_ANON_ID, SAVED_STATUSES, TODAY_VISIT_KEY, type Briefing, type Db, type Enrichment, type Item, type Judged, type RankedItem, type Reader, type ReviewCard, type SavedStatus, type ScoreScale, type Store, type Visit } from "./types";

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

/** A vector as text both databases keep alike: base64 of little-endian 32-bit floats (a quarter the size of JSON). */
export function packVector(v: readonly number[]): string {
  const bytes = Buffer.alloc(v.length * 4);
  v.forEach((x, i) => bytes.writeFloatLE(x, i * 4));
  return bytes.toString("base64");
}

export function unpackVector(text: string): Float32Array {
  const bytes = Buffer.from(text, "base64");
  const v = new Float32Array(bytes.length / 4);
  for (let i = 0; i < v.length; i++) v[i] = bytes.readFloatLE(i * 4);
  return v;
}

function toReader(r: Record<string, unknown>): Reader {
  return {
    id: String(r.id),
    email: String(r.email),
    industries: JSON.parse(String(r.industries)) as string[],
    unsubscribed: r.unsubscribed_at !== null,
  };
}

/**
 * A stored scale, 5 or 10 (ADR 0013), or undefined for anything else: read as 1-5, a score from some other scale
 * would rank silently wrong, so the paper is skipped and logged instead, and the rest of the list still shows. Rows
 * stored before scales were recorded already read 5, from the column's default.
 */
function knownScale(v: unknown, paperId: string): ScoreScale | undefined {
  const n = Number(v);
  if (n === 5 || n === 10) return n;
  console.warn(`Skipped paper ${paperId}: Unknown score scale ${String(v)}: scores are stored on 5 or 10`);
  return undefined;
}

/** A briefing's frozen items. Briefings published before scales were recorded have none: their scores are 1-5. */
function frozenItems(json: unknown): RankedItem[] {
  return (JSON.parse(String(json)) as RankedItem[]).flatMap((i) => {
    const scale = knownScale(i.judged.scale ?? 5, i.paper.id);
    return scale ? [{ ...i, judged: { ...i.judged, scale } }] : [];
  });
}

/** One key per owner for tables keyed by owner (visits). */
const ownerKey = (owner: { anonId: string } | { readerId: string }): string =>
  "anonId" in owner ? `anon:${owner.anonId}` : `reader:${owner.readerId}`;

const toStatus = (s: unknown): SavedStatus => (SAVED_STATUSES as readonly unknown[]).includes(s) ? (s as SavedStatus) : "exploring";

const toVisit = (r: Record<string, unknown>): Visit => ({
  seenBefore: r.seen_before === null ? null : String(r.seen_before),
  lastSeen: String(r.last_seen),
});

function ownerColumn(owner: { anonId: string } | { readerId: string }): [string, string] {
  return "anonId" in owner ? ["anon_id", owner.anonId] : ["reader_id", owner.readerId];
}

/**
 * A filter on `p.categories` for papers in at least one of `categories` (none given: no filter).
 * Categories are stored as JSON text, so '"cs.CR"' matches that category exactly.
 */
function inCategories(categories: readonly string[] | undefined): { sql: string; params: string[] } {
  if (!categories) return { sql: "", params: [] };
  return {
    sql: ` AND (${categories.map(() => "p.categories LIKE ?").join(" OR ") || "FALSE"})`,
    params: categories.map((c) => `%${JSON.stringify(c)}%`),
  };
}

/** `personal`: this is a personal Radar (RADAR_MODE=personal), which also runs the personal-only migrations. */
export function createStore(db: Db, now: () => Date = () => new Date(), { personal = false }: { personal?: boolean } = {}): Store {
  return {
    async migrate() {
      await db.run("CREATE TABLE IF NOT EXISTS schema_migrations (id INTEGER PRIMARY KEY)");
      const done = new Set((await db.query("SELECT id FROM schema_migrations")).map((r) => Number(r.id)));
      for (const m of MIGRATIONS) {
        if (done.has(m.id) || (m.personalOnly && !personal)) continue;
        for (const stmt of Array.isArray(m.sql) ? m.sql : [m.sql]) await db.run(stmt);
        await m.run?.(db);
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

    async hasPaper(id) {
      return (await db.query("SELECT 1 AS x FROM papers WHERE id = ?", [id])).length > 0;
    },

    async listPapers() {
      return (await db.query("SELECT * FROM papers ORDER BY published_at DESC, id")).map(toPaper);
    },

    async listPapersToEnrich(limit, categories) {
      const only = inCategories(categories);
      const rows = await db.query(
        `SELECT p.* FROM papers p LEFT JOIN paper_enrichment e ON e.paper_id = p.id
         WHERE (e.paper_id IS NULL OR e.status = 'not_enriched')${only.sql}
         ORDER BY e.attempts IS NOT NULL, e.last_attempt_at, p.published_at DESC, p.id
         LIMIT ?`,
        [...only.params, limit],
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
           difficulty, difficulty_reason, barriers, barriers_reason, scale, judged_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [paperId, j.opportunity, j.opportunityReason, j.commercial, j.commercialReason, j.difficulty, j.difficultyReason, j.barriers, j.barriersReason, j.scale, now().toISOString()],
      );
    },

    async saveRejudged(paperId, j) {
      // one UPDATE, so the old scores stay whole until the new ones replace them; judged_at is kept
      const changed = await db.run(
        `UPDATE paper_scores SET opportunity = ?, opportunity_reason = ?, commercial = ?, commercial_reason = ?,
           difficulty = ?, difficulty_reason = ?, barriers = ?, barriers_reason = ?, scale = ? WHERE paper_id = ?`,
        [j.opportunity, j.opportunityReason, j.commercial, j.commercialReason, j.difficulty, j.difficultyReason, j.barriers, j.barriersReason, j.scale, paperId],
      );
      return changed > 0;
    },

    async listPapersToRejudge(scale, limit, categories) {
      const only = inCategories(categories);
      const rows = await db.query(
        `SELECT p.* FROM papers p JOIN paper_scores s ON s.paper_id = p.id
         WHERE s.scale < ?${only.sql} ORDER BY p.published_at DESC, p.id LIMIT ?`,
        [scale, ...only.params, limit],
      );
      return rows.map(toPaper);
    },

    async countPapersToRejudge(scale, categories) {
      const only = inCategories(categories);
      const [row] = await db.query(
        `SELECT COUNT(*) AS n FROM papers p JOIN paper_scores s ON s.paper_id = p.id WHERE s.scale < ?${only.sql}`,
        [scale, ...only.params],
      );
      return Number(row?.n ?? 0);
    },

    async listPapersToJudge(limit, categories) {
      const only = inCategories(categories);
      const rows = await db.query(
        `SELECT p.* FROM papers p LEFT JOIN paper_scores s ON s.paper_id = p.id
         WHERE s.paper_id IS NULL${only.sql} ORDER BY p.published_at DESC, p.id LIMIT ?`,
        [...only.params, limit],
      );
      return rows.map(toPaper);
    },

    async countPapersToJudge(categories) {
      const only = inCategories(categories);
      const [row] = await db.query(
        `SELECT COUNT(*) AS n FROM papers p LEFT JOIN paper_scores s ON s.paper_id = p.id WHERE s.paper_id IS NULL${only.sql}`,
        only.params,
      );
      return Number(row?.n ?? 0);
    },

    async saveVector(paperId, model, vector) {
      await db.run("DELETE FROM paper_vectors WHERE paper_id = ?", [paperId]);
      await db.run("INSERT INTO paper_vectors (paper_id, model, vector, embedded_at) VALUES (?, ?, ?, ?)", [paperId, model, packVector(vector), now().toISOString()]);
    },

    async listPapersToEmbed(model, limit) {
      const rows = await db.query(
        `SELECT p.* FROM papers p JOIN paper_scores s ON s.paper_id = p.id
         LEFT JOIN paper_vectors v ON v.paper_id = p.id AND v.model = ?
         WHERE v.paper_id IS NULL ORDER BY p.published_at DESC, p.id LIMIT ?`,
        [model, limit],
      );
      return rows.map(toPaper);
    },

    async countPapersToEmbed(model) {
      const [row] = await db.query(
        `SELECT COUNT(*) AS n FROM papers p JOIN paper_scores s ON s.paper_id = p.id
         LEFT JOIN paper_vectors v ON v.paper_id = p.id AND v.model = ? WHERE v.paper_id IS NULL`,
        [model],
      );
      return Number(row?.n ?? 0);
    },

    async listVectors(model, paperIds) {
      if (paperIds?.length === 0) return new Map();
      const only = paperIds ? ` AND paper_id IN (${paperIds.map(() => "?").join(", ")})` : "";
      const rows = await db.query(`SELECT paper_id, vector FROM paper_vectors WHERE model = ?${only}`, [model, ...(paperIds ?? [])]);
      return new Map(rows.map((r) => [String(r.paper_id), unpackVector(String(r.vector))]));
    },

    async listItems(filter = {}) {
      const only = inCategories(filter.categories);
      const since = filter.since ? " AND p.published_at >= ?" : "";
      const after = filter.judgedAfter ? " AND s.judged_at > ?" : "";
      const one = filter.paperId !== undefined ? " AND p.id = ?" : "";
      const where = `WHERE 1 = 1${only.sql}${since}${after}${one}`;
      const params = [
        ...only.params,
        ...(filter.since ? [filter.since] : []),
        ...(filter.judgedAfter ? [filter.judgedAfter] : []),
        ...(filter.paperId !== undefined ? [filter.paperId] : []),
      ];
      const rows = await db.query(
        `SELECT p.*, s.opportunity, s.opportunity_reason, s.commercial, s.commercial_reason, s.difficulty,
           s.difficulty_reason, s.barriers, s.barriers_reason, s.scale, s.judged_at, e.citation_count
         FROM papers p JOIN paper_scores s ON s.paper_id = p.id
         LEFT JOIN paper_enrichment e ON e.paper_id = p.id
         ${where}
         ORDER BY p.published_at DESC, p.id`,
        params,
      );
      // The same papers' linked repos in one query, rather than one query per paper.
      const reposOf = new Map<string, Record<string, unknown>[]>();
      if (rows.length > 0) {
        const repoRows = await db.query(
          `SELECT r.* FROM paper_repos r JOIN papers p ON p.id = r.paper_id JOIN paper_scores s ON s.paper_id = p.id
           ${where} ORDER BY r.stars DESC, r.full_name`,
          params,
        );
        for (const x of repoRows) {
          const id = String(x.paper_id);
          reposOf.set(id, [...(reposOf.get(id) ?? []), x]);
        }
      }
      const items: Item[] = [];
      for (const r of rows) {
        const paper = toPaper(r);
        const scale = knownScale(r.scale, paper.id);
        if (!scale) continue;
        const repos = reposOf.get(paper.id) ?? [];
        const judged: Judged = {
          scale,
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
          judgedAt: String(r.judged_at),
        });
      }
      return items;
    },

    async latestJudgedAt() {
      const [r] = await db.query("SELECT MAX(judged_at) AS at FROM paper_scores");
      return r?.at == null ? undefined : String(r.at);
    },

    async publishBriefing(industry, week, items: RankedItem[], candidates: RankedItem[] = []) {
      const added = await db.run(
        "INSERT INTO briefings (industry, week, items, candidates, published_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (industry, week) DO NOTHING",
        [industry, week, JSON.stringify(items), JSON.stringify(candidates), now().toISOString()],
      );
      return added > 0;
    },

    async getBriefing(industry, week): Promise<Briefing | undefined> {
      const [r] = await db.query("SELECT * FROM briefings WHERE industry = ? AND week = ?", [industry, week]);
      if (!r) return undefined;
      return { industry, week, items: frozenItems(r.items),
        candidates: frozenItems(r.candidates ?? "[]"),
        publishedAt: String(r.published_at) };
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

    async getBreakdown(paperId) {
      const [row] = await db.query("SELECT breakdown, pages, made_at FROM breakdowns WHERE paper_id = ?", [paperId]);
      if (!row) return undefined;
      return { paperId, breakdown: JSON.parse(String(row.breakdown)) as Breakdown, pages: Number(row.pages), madeAt: String(row.made_at) };
    },

    async saveBreakdown(paperId, breakdown, pages) {
      const added = await db.run(
        "INSERT INTO breakdowns (paper_id, breakdown, pages, made_at) VALUES (?, ?, ?, ?) ON CONFLICT (paper_id) DO NOTHING",
        [paperId, JSON.stringify(breakdown), pages, now().toISOString()],
      );
      return added > 0;
    },

    async listBreakdownIds() {
      return new Set((await db.query("SELECT paper_id FROM breakdowns")).map((r) => String(r.paper_id)));
    },

    async recordBreakdownFailure(paperId) {
      await db.run(
        `INSERT INTO breakdown_failures (paper_id, failures, last_failed_at) VALUES (?, 1, ?)
         ON CONFLICT (paper_id) DO UPDATE SET failures = breakdown_failures.failures + 1, last_failed_at = excluded.last_failed_at`,
        [paperId, now().toISOString()],
      );
      const [row] = await db.query("SELECT failures FROM breakdown_failures WHERE paper_id = ?", [paperId]);
      return Number(row?.failures ?? 0);
    },

    async listBreakdownFailures() {
      return new Map((await db.query("SELECT paper_id, failures FROM breakdown_failures")).map((r) => [String(r.paper_id), Number(r.failures)]));
    },

    async getBreakdownFailures(paperId) {
      const [row] = await db.query("SELECT failures FROM breakdown_failures WHERE paper_id = ?", [paperId]);
      return Number(row?.failures ?? 0);
    },

    async recordNoPdf(paperId) {
      await db.run("INSERT INTO papers_without_pdf (paper_id, found_at) VALUES (?, ?) ON CONFLICT (paper_id) DO NOTHING", [paperId, now().toISOString()]);
    },

    async hasNoPdf(paperId) {
      return (await db.query("SELECT 1 FROM papers_without_pdf WHERE paper_id = ?", [paperId])).length > 0;
    },

    async recordOpening(owner, paperId) {
      await db.run("INSERT INTO paper_openings (owner, paper_id, opened_at) VALUES (?, ?, ?) ON CONFLICT (owner, paper_id) DO NOTHING", [
        ownerKey(owner),
        paperId,
        now().toISOString(),
      ]);
    },

    async listOpenings(owner) {
      const rows = await db.query("SELECT paper_id, opened_at FROM paper_openings WHERE owner = ? ORDER BY opened_at, paper_id", [ownerKey(owner)]);
      return new Map(rows.map((r) => [String(r.paper_id), String(r.opened_at)]));
    },

    async listReviewCards(owner) {
      const rows = await db.query("SELECT paper_id, question, step, due, reviewed_at FROM review_cards WHERE owner = ? ORDER BY paper_id, question", [ownerKey(owner)]);
      return rows.map(
        (r): ReviewCard => ({ paperId: String(r.paper_id), question: Number(r.question), step: Number(r.step), due: String(r.due), reviewedAt: String(r.reviewed_at) }),
      );
    },

    async saveReviewCard(owner, { paperId, question, step, due, reviewedAt }) {
      await db.run(
        `INSERT INTO review_cards (owner, paper_id, question, step, due, reviewed_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (owner, paper_id, question) DO UPDATE SET step = excluded.step, due = excluded.due, reviewed_at = excluded.reviewed_at`,
        [ownerKey(owner), paperId, question, step, due, reviewedAt],
      );
    },

    async upsertReader(email) {
      const clean = email.trim().toLowerCase();
      await db.run("INSERT INTO readers (id, email, industries, created_at) VALUES (?, ?, '[]', ?) ON CONFLICT (email) DO NOTHING", [
        randomUUID(),
        clean,
        now().toISOString(),
      ]);
      const [row] = await db.query("SELECT * FROM readers WHERE email = ?", [clean]);
      return toReader(row!);
    },

    async addToWaitlist(email) {
      const added = await db.run("INSERT INTO waitlist (email, created_at) VALUES (?, ?) ON CONFLICT (email) DO NOTHING", [email, now().toISOString()]);
      return added > 0;
    },

    async listVisits(owner) {
      const rows = await db.query("SELECT industry, seen_before, last_seen FROM visits WHERE owner = ? AND industry <> ?", [ownerKey(owner), TODAY_VISIT_KEY]);
      return new Map(rows.map((r) => [String(r.industry), toVisit(r)]));
    },

    async saveVisit(owner, industry, visit) {
      await db.run(
        `INSERT INTO visits (owner, industry, seen_before, last_seen) VALUES (?, ?, ?, ?)
         ON CONFLICT (owner, industry) DO UPDATE SET seen_before = excluded.seen_before, last_seen = excluded.last_seen`,
        [ownerKey(owner), industry, visit.seenBefore, visit.lastSeen],
      );
    },

    async getMix(owner) {
      const [row] = await db.query("SELECT mix FROM reader_mixes WHERE owner = ?", [ownerKey(owner)]);
      return row ? String(row.mix) : undefined;
    },

    async saveMix(owner, mix) {
      if (mix === undefined) {
        await db.run("DELETE FROM reader_mixes WHERE owner = ?", [ownerKey(owner)]);
        return;
      }
      await db.run(
        `INSERT INTO reader_mixes (owner, mix, updated_at) VALUES (?, ?, ?)
         ON CONFLICT (owner) DO UPDATE SET mix = excluded.mix, updated_at = excluded.updated_at`,
        [ownerKey(owner), mix, now().toISOString()],
      );
    },

    async listMarks(owner, paperId) {
      const rows = await db.query("SELECT id, page, kind, data FROM marks WHERE owner = ? AND paper_id = ? ORDER BY page, id", [ownerKey(owner), paperId]);
      // checked again on the way out, so a row from an older or newer shape can't break the reader
      return rows.flatMap((r) => {
        let data: unknown;
        try {
          data = JSON.parse(String(r.data));
        } catch {
          console.warn(`Skipped mark ${String(r.id)} on paper ${paperId}: its data isn't JSON`);
          return [];
        }
        const mark = parseMark({ ...(typeof data === "object" && data ? data : {}), id: String(r.id), page: Number(r.page), kind: String(r.kind) });
        return mark ? [mark] : [];
      });
    },

    async saveMarks(owner, paperId, { add, remove }) {
      const key = ownerKey(owner);
      for (const id of remove) await db.run("DELETE FROM marks WHERE owner = ? AND paper_id = ? AND id = ?", [key, paperId, id]);
      const at = now().toISOString();
      for (const mark of add) {
        const { id, page, kind, ...data }: Mark = mark;
        await db.run(
          `INSERT INTO marks (owner, paper_id, id, page, kind, data, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (owner, paper_id, id) DO UPDATE SET page = excluded.page, kind = excluded.kind, data = excluded.data, updated_at = excluded.updated_at`,
          [key, paperId, id, page, kind, JSON.stringify(data), at],
        );
      }
    },

    async countAttempt(key, expiresAt) {
      await db.run("DELETE FROM rate_counts WHERE expires_at < ?", [now().toISOString()]);
      const [row] = await db.query(
        "INSERT INTO rate_counts (key, n, expires_at) VALUES (?, 1, ?) ON CONFLICT (key) DO UPDATE SET n = rate_counts.n + 1 RETURNING n",
        [key, expiresAt.toISOString()],
      );
      return Number(row?.n ?? 0);
    },

    async getReader(id) {
      const [row] = await db.query("SELECT * FROM readers WHERE id = ?", [id]);
      return row ? toReader(row) : undefined;
    },

    async setIndustries(readerId, industries) {
      await db.run("UPDATE readers SET industries = ?, unsubscribed_at = NULL WHERE id = ?", [JSON.stringify([...new Set(industries)]), readerId]);
    },

    async dropIndustries(readerId, drop) {
      // Read and write in one guarded step: a change made since the read (a new choice, an
      // unsubscribe) is kept, and unsubscribed_at is never touched.
      const [row] = await db.query("SELECT industries FROM readers WHERE id = ?", [readerId]);
      if (!row) return;
      const before = String(row.industries);
      const after = JSON.stringify((JSON.parse(before) as string[]).filter((i) => !drop.includes(i)));
      if (after !== before) await db.run("UPDATE readers SET industries = ? WHERE id = ? AND industries = ?", [after, readerId, before]);
    },

    async unsubscribe(readerId) {
      await db.run("UPDATE readers SET unsubscribed_at = ? WHERE id = ?", [now().toISOString(), readerId]);
    },

    async listReadersToEmail(week) {
      const rows = await db.query(
        `SELECT r.* FROM readers r LEFT JOIN email_sends s ON s.reader_id = r.id AND s.week = ?
         WHERE r.unsubscribed_at IS NULL AND r.industries <> '[]' AND s.reader_id IS NULL ORDER BY r.created_at, r.id`,
        [week],
      );
      return rows.map(toReader);
    },

    async markEmailed(readerId, week) {
      await db.run("INSERT INTO email_sends (reader_id, week, sent_at) VALUES (?, ?, ?) ON CONFLICT (reader_id, week) DO NOTHING", [
        readerId,
        week,
        now().toISOString(),
      ]);
    },

    async saveLoginToken(tokenHash, email, expiresAt) {
      await db.run("INSERT INTO login_tokens (token_hash, email, expires_at) VALUES (?, ?, ?)", [tokenHash, email.trim().toLowerCase(), expiresAt.toISOString()]);
    },

    async consumeLoginToken(tokenHash) {
      const used = await db.run("UPDATE login_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?", [
        now().toISOString(),
        tokenHash,
        now().toISOString(),
      ]);
      if (used === 0) return undefined;
      const [row] = await db.query("SELECT email FROM login_tokens WHERE token_hash = ?", [tokenHash]);
      return row ? String(row.email) : undefined;
    },

    async saveSession(tokenHash, readerId, expiresAt) {
      await db.run("INSERT INTO sessions (token_hash, reader_id, expires_at) VALUES (?, ?, ?)", [tokenHash, readerId, expiresAt.toISOString()]);
    },

    async getSessionReader(tokenHash) {
      const [row] = await db.query(
        "SELECT r.* FROM sessions s JOIN readers r ON r.id = s.reader_id WHERE s.token_hash = ? AND s.expires_at > ?",
        [tokenHash, now().toISOString()],
      );
      return row ? toReader(row) : undefined;
    },

    async deleteSession(tokenHash) {
      await db.run("DELETE FROM sessions WHERE token_hash = ?", [tokenHash]);
    },

    async deleteReaderSessions(readerId) {
      await db.run("DELETE FROM sessions WHERE reader_id = ?", [readerId]);
    },

    async saveFeedback(owner, paperId, kind) {
      const [col, id] = ownerColumn(owner);
      // A reader holds one thumb per paper: a new thumb replaces the other one. The same thumb again keeps its
      // row and its time (Today tells a fresh thumbs-down from an old one). Saving twice keeps one row.
      const clear = kind === "thumbs_up" ? ["thumbs_down"] : kind === "thumbs_down" ? ["thumbs_up"] : [kind];
      await db.run(`DELETE FROM feedback WHERE ${col} = ? AND paper_id = ? AND kind IN (${clear.map(() => "?").join(", ")})`, [id, paperId, ...clear]);
      await db.run(`INSERT INTO feedback (paper_id, kind, ${col}, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`, [paperId, kind, id, now().toISOString()]);
    },

    async removeFeedback(owner, paperId, kind) {
      const [col, id] = ownerColumn(owner);
      await db.run(`DELETE FROM feedback WHERE ${col} = ? AND paper_id = ? AND kind = ?`, [id, paperId, kind]);
      // unsaving keeps nothing behind
      if (kind === "save") await db.run("DELETE FROM saved_notes WHERE owner = ? AND paper_id = ?", [ownerKey(owner), paperId]);
    },

    async listSaved(owner) {
      const [col, id] = ownerColumn(owner);
      const rows = await db.query(
        `SELECT p.*, f.created_at AS saved_at, n.note, n.status FROM feedback f JOIN papers p ON p.id = f.paper_id
         LEFT JOIN saved_notes n ON n.owner = ? AND n.paper_id = f.paper_id
         WHERE f.${col} = ? AND f.kind = 'save' ORDER BY f.created_at DESC, p.id`,
        [ownerKey(owner), id],
      );
      return rows.map((r) => ({
        paper: toPaper(r),
        note: r.note === null || r.note === undefined ? "" : String(r.note),
        status: toStatus(r.status),
        savedAt: String(r.saved_at),
      }));
    },

    async updateSaved(owner, paperId, change) {
      const [col, id] = ownerColumn(owner);
      const [saved] = await db.query(`SELECT 1 AS x FROM feedback WHERE ${col} = ? AND paper_id = ? AND kind = 'save'`, [id, paperId]);
      if (!saved) return false;
      const key = ownerKey(owner);
      const [row] = await db.query("SELECT note, status FROM saved_notes WHERE owner = ? AND paper_id = ?", [key, paperId]);
      const note = change.note ?? (row ? String(row.note) : "");
      const status = change.status ?? toStatus(row?.status);
      await db.run(
        `INSERT INTO saved_notes (owner, paper_id, note, status, updated_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (owner, paper_id) DO UPDATE SET note = excluded.note, status = excluded.status, updated_at = excluded.updated_at`,
        [key, paperId, note, status, now().toISOString()],
      );
      return true;
    },

    async feedbackTotals() {
      // Only signed-in readers count: an anonymous id costs nothing to make, so it must not move the ranking.
      const rows = await db.query("SELECT paper_id, kind, COUNT(*) AS n FROM feedback WHERE reader_id IS NOT NULL AND kind IN ('thumbs_up', 'thumbs_down') GROUP BY paper_id, kind");
      const totals = new Map<string, number>();
      for (const r of rows) {
        const id = String(r.paper_id);
        totals.set(id, (totals.get(id) ?? 0) + (r.kind === "thumbs_up" ? 1 : -1) * Number(r.n));
      }
      return totals;
    },

    async listTaste(owner) {
      const [col, id] = ownerColumn(owner);
      const rows = await db.query(
        `SELECT DISTINCT p.*, f.kind FROM feedback f JOIN papers p ON p.id = f.paper_id WHERE f.${col} = ? ORDER BY p.id, f.kind`,
        [id],
      );
      // a dropped save is neither a like nor a dislike; a thumb on the same paper still counts
      const dropped = new Set(
        (await db.query("SELECT paper_id FROM saved_notes WHERE owner = ? AND status = 'dropped'", [ownerKey(owner)])).map((r) => String(r.paper_id)),
      );
      const liked = new Map<string, Paper>();
      const disliked = new Map<string, Paper>();
      for (const r of rows) {
        if (r.kind === "save" && dropped.has(String(r.id))) continue;
        (r.kind === "thumbs_down" ? disliked : liked).set(String(r.id), toPaper(r));
      }
      // a thumbs-down beats a save of the same paper: it counts once, as disliked
      for (const id of disliked.keys()) liked.delete(id);
      return { liked: [...liked.values()], disliked: [...disliked.values()] };
    },

    async likedBeforeHiding(owner, paperIds) {
      if (paperIds.length === 0) return [];
      const [col, id] = ownerColumn(owner);
      // Not for me's thumbs-down replaced any thumbs-up, but a save stays, so the save is what tells. Before the
      // press, listTaste counted a saved paper as liked by its save, or for a dropped save by its thumbs-up. Save
      // always adds a thumbs-up, and in personal mode it is the only way to add one, so a dropped save still had
      // it. That is wrong only for a hosted reader who gave a thumbs-up, saved, dropped the save, then took the
      // thumb back: that paper wasn't liked, yet counts as liked while Undo shows. A paper liked by a thumbs-up
      // alone leaves no trace after the press, so it isn't found here.
      const rows = await db.query(
        `SELECT DISTINCT p.* FROM feedback f JOIN papers p ON p.id = f.paper_id
         WHERE f.${col} = ? AND f.kind = 'save' AND f.paper_id IN (${paperIds.map(() => "?").join(", ")}) ORDER BY p.id`,
        [id, ...paperIds],
      );
      return rows.map(toPaper);
    },

    async listFeedback(owner) {
      const [col, id] = ownerColumn(owner);
      const rows = await db.query(`SELECT paper_id, kind FROM feedback WHERE ${col} = ? ORDER BY created_at, paper_id, kind`, [id]);
      return rows.map((r) => ({ paperId: String(r.paper_id), kind: String(r.kind) }));
    },

    async thumbsDownSince(owner, since) {
      const [col, id] = ownerColumn(owner);
      const rows = await db.query(`SELECT paper_id FROM feedback WHERE ${col} = ? AND kind = 'thumbs_down' AND created_at > ? ORDER BY paper_id`, [id, since]);
      return rows.map((r) => String(r.paper_id));
    },

    async hideItem(owner, paperId) {
      await db.run("INSERT INTO hidden_items (owner, paper_id, hidden_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", [ownerKey(owner), paperId, now().toISOString()]);
    },

    async unhideItem(owner, paperId) {
      await db.run("DELETE FROM hidden_items WHERE owner = ? AND paper_id = ?", [ownerKey(owner), paperId]);
    },

    async listHidden(owner, since) {
      const after = since === undefined ? "" : " AND hidden_at > ?";
      const rows = await db.query(`SELECT paper_id FROM hidden_items WHERE owner = ?${after} ORDER BY hidden_at, paper_id`, [
        ownerKey(owner),
        ...(since === undefined ? [] : [since]),
      ]);
      return rows.map((r) => String(r.paper_id));
    },

    async claimAnonymousFeedback(anonId, readerId) {
      // the personal reader's data is never claimed, whatever a cookie says
      if (anonId === PERSONAL_ANON_ID) return 0;
      // The reader's own answer wins: drop anonymous rows that clash with it, so a paper keeps one thumb.
      await db.run(
        `DELETE FROM feedback WHERE anon_id = ? AND EXISTS (
           SELECT 1 FROM feedback r WHERE r.reader_id = ? AND r.paper_id = feedback.paper_id
             AND (r.kind = feedback.kind OR (r.kind IN ('thumbs_up', 'thumbs_down') AND feedback.kind IN ('thumbs_up', 'thumbs_down'))))`,
        [anonId, readerId],
      );
      // notes follow the saves; the reader's own note wins where both have one
      const [anonKey, readerKey] = [ownerKey({ anonId }), ownerKey({ readerId })];
      await db.run("DELETE FROM saved_notes WHERE owner = ? AND paper_id IN (SELECT paper_id FROM saved_notes WHERE owner = ?)", [anonKey, readerKey]);
      await db.run("UPDATE saved_notes SET owner = ? WHERE owner = ?", [readerKey, anonKey]);
      await db.run("DELETE FROM hidden_items WHERE owner = ? AND paper_id IN (SELECT paper_id FROM hidden_items WHERE owner = ?)", [anonKey, readerKey]);
      await db.run("UPDATE hidden_items SET owner = ? WHERE owner = ?", [readerKey, anonKey]);
      return db.run("UPDATE feedback SET reader_id = ?, anon_id = NULL WHERE anon_id = ?", [readerId, anonId]);
    },

    close: () => db.close(),
  };
}

/** DATABASE_URL: `postgres://...` for Postgres, `sqlite:<path>` (or unset: `sqlite:radar.db`) for local SQLite. */
export function openStoreFromEnv(url = process.env.DATABASE_URL): Store {
  const target = url ?? "sqlite:radar.db";
  const options = { personal: isPersonal() };
  if (/^postgres(ql)?:\/\//.test(target)) return createStore(openPostgres(target), undefined, options);
  if (target.startsWith("sqlite:")) return createStore(openSqlite(target.slice("sqlite:".length)), undefined, options);
  throw new Error("DATABASE_URL must start with postgres://, postgresql:// or sqlite:");
}
