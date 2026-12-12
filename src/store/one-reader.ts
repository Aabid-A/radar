import { PERSONAL_ANON_ID, type Db } from "./types";

const THUMBS = "('thumbs_up', 'thumbs_down')";

/**
 * Personal mode's one-time merge (#94): every browser used to be its own anonymous reader. This folds
 * all their saves, thumbs, notes, hidden items and visits into the one personal reader:
 *
 * - saves (and any other non-thumb feedback): one per paper, keeping the first save's time;
 * - thumbs: where browsers rated the same paper, the most recent rating wins (a tie keeps the thumbs-up);
 * - notes: notes on the same paper are joined, newest first, and the newest note's saved status is kept;
 * - hidden items: one per paper, keeping the earliest, unless the winning thumb is a thumbs-up: a later
 *   Save or thumbs-up on another browser showed the paper again, as it does on one browser;
 * - visits: per industry (and Today), the latest visit.
 *
 * Signed-in readers' rows are left alone. There is no transaction, so every step copies before it
 * deletes, and running it again (after a crash part-way, or on a merged database) changes nothing.
 */
export async function mergeAnonymousReaders(db: Db): Promise<void> {
  const me = PERSONAL_ANON_ID;
  const key = `anon:${me}`;
  // an anonymous row: a browser's, not yet claimed by a reader
  const anon = "anon_id IS NOT NULL AND reader_id IS NULL";

  // Saves first: notes follow them.
  await db.run(
    `INSERT INTO feedback (paper_id, kind, anon_id, reader_id, created_at)
     SELECT paper_id, kind, ?, NULL, MIN(created_at) FROM feedback
     WHERE ${anon} AND kind NOT IN ${THUMBS} GROUP BY paper_id, kind
     ON CONFLICT DO NOTHING`,
    [me],
  );
  await db.run(`DELETE FROM feedback WHERE ${anon} AND anon_id <> ? AND kind NOT IN ${THUMBS}`, [me]);

  // Thumbs: an anonymous thumb g beats f on the same paper when it is newer, or as new and a thumbs-up
  // against a thumbs-down.
  const beats = (g: string, f: string) =>
    `${g}.anon_id IS NOT NULL AND ${g}.reader_id IS NULL AND ${g}.paper_id = ${f}.paper_id AND ${g}.kind IN ${THUMBS}
     AND (${g}.created_at > ${f}.created_at OR (${g}.created_at = ${f}.created_at AND ${g}.kind = 'thumbs_up' AND ${f}.kind = 'thumbs_down'))`;
  // Drop the personal reader's thumb where another browser's is newer, copy each paper's winning thumb, then
  // drop the browsers' thumbs.
  await db.run(`DELETE FROM feedback WHERE anon_id = ? AND reader_id IS NULL AND kind IN ${THUMBS} AND EXISTS (SELECT 1 FROM feedback g WHERE ${beats("g", "feedback")})`, [me]);
  await db.run(
    `INSERT INTO feedback (paper_id, kind, anon_id, reader_id, created_at)
     SELECT f.paper_id, f.kind, ?, NULL, f.created_at FROM feedback f
     WHERE f.anon_id <> ? AND f.reader_id IS NULL AND f.kind IN ${THUMBS} AND NOT EXISTS (SELECT 1 FROM feedback g WHERE ${beats("g", "f")})
     ON CONFLICT DO NOTHING`,
    [me, me],
  );
  await db.run(`DELETE FROM feedback WHERE ${anon} AND anon_id <> ? AND kind IN ${THUMBS}`, [me]);

  await mergeNotes(db, key);

  // Hidden items follow the thumbs above: one whose winning thumb is a thumbs-up is shown again.
  const liked = "EXISTS (SELECT 1 FROM feedback f WHERE f.anon_id = ? AND f.reader_id IS NULL AND f.paper_id = hidden_items.paper_id AND f.kind = 'thumbs_up')";
  await db.run(
    `INSERT INTO hidden_items (owner, paper_id, hidden_at)
     SELECT ?, paper_id, MIN(hidden_at) FROM hidden_items WHERE owner LIKE 'anon:%' AND NOT ${liked} GROUP BY paper_id
     ON CONFLICT DO NOTHING`,
    [key, me],
  );
  await db.run(`DELETE FROM hidden_items WHERE owner = ? AND ${liked}`, [key, me]);
  await db.run("DELETE FROM hidden_items WHERE owner LIKE 'anon:%' AND owner <> ?", [key]);

  // The latest visit per industry; on a tie, the lowest owner key, so a rerun picks the same row.
  await db.run(
    `INSERT INTO visits (owner, industry, seen_before, last_seen)
     SELECT ?, v.industry, v.seen_before, v.last_seen FROM visits v
     WHERE v.owner LIKE 'anon:%' AND v.owner <> ? AND NOT EXISTS (
       SELECT 1 FROM visits w WHERE w.owner LIKE 'anon:%' AND w.industry = v.industry
         AND (w.last_seen > v.last_seen OR (w.last_seen = v.last_seen AND w.owner < v.owner)))
     ON CONFLICT (owner, industry) DO UPDATE SET seen_before = excluded.seen_before, last_seen = excluded.last_seen`,
    [key, key],
  );
  await db.run("DELETE FROM visits WHERE owner LIKE 'anon:%' AND owner <> ?", [key]);
}

const SEPARATOR = "\n\n";

/** Join each paper's anonymous notes into the personal reader's row, newest first. */
async function mergeNotes(db: Db, key: string): Promise<void> {
  const rows = await db.query("SELECT owner, paper_id, note, status, updated_at FROM saved_notes WHERE owner LIKE 'anon:%'");
  const byPaper = new Map<string, Record<string, unknown>[]>();
  for (const r of rows) byPaper.set(String(r.paper_id), [...(byPaper.get(String(r.paper_id)) ?? []), r]);
  for (const [paperId, notes] of byPaper) {
    if (notes.every((n) => n.owner === key)) continue;
    // Newest first. On a tie the personal row goes first: after a merge it already holds the others' notes.
    notes.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)) || Number(b.owner === key) - Number(a.owner === key));
    let joined = "";
    for (const n of notes) {
      const text = String(n.note).trim();
      // A note already in the joined text (a rerun after a crash, or the same words twice) is not added again.
      if (!text || `${SEPARATOR}${joined}${SEPARATOR}`.includes(`${SEPARATOR}${text}${SEPARATOR}`)) continue;
      joined = joined ? `${joined}${SEPARATOR}${text}` : text;
    }
    const newest = notes[0]!;
    await db.run(
      `INSERT INTO saved_notes (owner, paper_id, note, status, updated_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (owner, paper_id) DO UPDATE SET note = excluded.note, status = excluded.status, updated_at = excluded.updated_at`,
      [key, paperId, joined, String(newest.status), String(newest.updated_at)],
    );
    await db.run("DELETE FROM saved_notes WHERE owner LIKE 'anon:%' AND owner <> ? AND paper_id = ?", [key, paperId]);
  }
}
