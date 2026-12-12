import { describe, expect, it } from "vitest";
import { createStore } from ".";
import { notForMe, saveItem } from "@/rank/feedback";
import { mergeAnonymousReaders } from "./one-reader";
import { openSqlite } from "./sqlite";
import { PERSONAL_ANON_ID, TODAY_VISIT_KEY, type Db } from "./types";

const p = (id: string) => ({ id, title: id, authors: [], abstract: "", categories: ["cs.CR"], publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: id, pdfUrl: null });
const me = { anonId: PERSONAL_ANON_ID };

/** A database as a personal Radar had it before #94: two browsers (laptop, iPad) with overlapping feedback, and one signed-in reader. */
async function twoBrowsers() {
  const db = openSqlite(":memory:");
  let t = 0;
  const clock = () => new Date(Date.UTC(2026, 11, 1, 9, 0, t++));
  const before = createStore(db, clock); // not personal: the merge doesn't run yet
  await before.migrate();
  await before.savePapers(["a", "b", "c", "d", "e"].map(p));
  const laptop = { anonId: "laptop" };
  const ipad = { anonId: "ipad" };
  const reader = { readerId: (await before.upsertReader("r@x.test")).id };

  await before.saveFeedback(laptop, "a", "save"); // the first save of a
  await before.saveFeedback(laptop, "a", "thumbs_up");
  await before.updateSaved(laptop, "a", { note: "Laptop note on a" });
  await before.saveFeedback(laptop, "b", "save");
  await before.saveFeedback(laptop, "c", "thumbs_up"); // older rating of c
  await before.saveFeedback(laptop, "e", "thumbs_down"); // newer rating of e, below
  await before.hideItem(laptop, "d");
  await before.saveVisit(laptop, "security", { seenBefore: null, lastSeen: "2026-12-01T10:00:00.000Z" });
  await before.saveVisit(laptop, TODAY_VISIT_KEY, { seenBefore: "2026-12-02T08:00:00.000Z", lastSeen: "2026-12-02T09:00:00.000Z" });

  await before.saveFeedback(ipad, "a", "save");
  await before.updateSaved(ipad, "a", { note: "iPad note on a", status: "building" }); // the newest note on a
  await before.saveFeedback(ipad, "c", "thumbs_down"); // newer rating of c: wins
  await before.hideItem(ipad, "d");
  await before.hideItem(ipad, "c");
  await before.saveVisit(ipad, "security", { seenBefore: "2026-12-01T12:00:00.000Z", lastSeen: "2026-12-03T10:00:00.000Z" });
  await before.saveVisit(ipad, "fintech", { seenBefore: null, lastSeen: "2026-12-02T10:00:00.000Z" });
  await before.saveVisit(ipad, TODAY_VISIT_KEY, { seenBefore: null, lastSeen: "2026-12-01T09:00:00.000Z" });
  // e: the iPad rated it first, the laptop later
  await db.run("UPDATE feedback SET created_at = '2026-11-01T00:00:00.000Z' WHERE anon_id = 'laptop' AND paper_id = 'e'");
  await db.run("INSERT INTO feedback (paper_id, kind, anon_id, reader_id, created_at) VALUES ('e', 'thumbs_up', 'ipad', NULL, '2026-10-01T00:00:00.000Z')");

  await before.saveFeedback(reader, "b", "save");
  await before.updateSaved(reader, "b", { note: "Reader note" });
  const [first] = await db.query("SELECT created_at FROM feedback WHERE anon_id = 'laptop' AND paper_id = 'a' AND kind = 'save'");
  return { db, clock, reader, firstSaveOfA: String(first!.created_at) };
}

/** Every row of the per-owner tables, for comparing two runs. */
async function snapshot(db: Db) {
  return {
    feedback: await db.query("SELECT * FROM feedback ORDER BY paper_id, kind, anon_id, reader_id"),
    notes: await db.query("SELECT * FROM saved_notes ORDER BY owner, paper_id"),
    hidden: await db.query("SELECT * FROM hidden_items ORDER BY owner, paper_id"),
    visits: await db.query("SELECT * FROM visits ORDER BY owner, industry"),
  };
}

describe("one reader in personal mode (#94)", () => {
  it("merges two browsers into the personal reader with no losses and no duplicates", async () => {
    const { db, clock, reader, firstSaveOfA } = await twoBrowsers();
    const store = createStore(db, clock, { personal: true });
    await store.migrate();

    // saves: a and b once each, a keeping its first save time; notes joined newest first; newest status kept
    const saved = await store.listSaved(me);
    expect(saved.map((s) => [s.paper.id, s.note, s.status])).toEqual([
      ["b", "", "exploring"],
      ["a", "iPad note on a\n\nLaptop note on a", "building"],
    ]);
    expect(saved.find((s) => s.paper.id === "a")!.savedAt).toBe(firstSaveOfA);
    // thumbs: the most recent rating of a paper wins
    expect((await store.listFeedback(me)).filter((f) => f.kind !== "save").sort((x, y) => x.paperId.localeCompare(y.paperId))).toEqual([
      { paperId: "a", kind: "thumbs_up" },
      { paperId: "c", kind: "thumbs_down" },
      { paperId: "e", kind: "thumbs_down" },
    ]);
    expect(await store.listHidden(me)).toEqual(["d", "c"]);
    // visits: the latest per industry, Today's included
    expect(Object.fromEntries(await store.listVisits(me))).toEqual({
      security: { seenBefore: "2026-12-01T12:00:00.000Z", lastSeen: "2026-12-03T10:00:00.000Z" },
      fintech: { seenBefore: null, lastSeen: "2026-12-02T10:00:00.000Z" },
    });
    // (Today records no visits since ADR 0010, but older databases still hold them when they merge)
    expect(await db.query("SELECT owner, seen_before, last_seen FROM visits WHERE industry = ?", [TODAY_VISIT_KEY])).toEqual([
      { owner: `anon:${PERSONAL_ANON_ID}`, seen_before: "2026-12-02T08:00:00.000Z", last_seen: "2026-12-02T09:00:00.000Z" },
    ]);

    // nothing is left on the browsers, and the signed-in reader is untouched
    for (const anonId of ["laptop", "ipad"]) {
      expect(await store.listFeedback({ anonId })).toEqual([]);
      expect(await store.listHidden({ anonId })).toEqual([]);
      expect((await store.listVisits({ anonId })).size).toBe(0);
    }
    expect((await store.listSaved(reader)).map((s) => [s.paper.id, s.note])).toEqual([["b", "Reader note"]]);
  });

  it("changes nothing when run again, or rerun after stopping part-way", async () => {
    const { db, clock } = await twoBrowsers();
    await createStore(db, clock, { personal: true }).migrate();
    const once = await snapshot(db);
    await createStore(db, clock, { personal: true }).migrate();
    await mergeAnonymousReaders(db);
    expect(await snapshot(db)).toEqual(once);
    // as if it stopped after copying a note but before deleting the browser's copy
    await db.run("INSERT INTO saved_notes (owner, paper_id, note, status, updated_at) VALUES ('anon:laptop', 'a', 'Laptop note on a', 'exploring', '2026-12-01T09:00:02.000Z')");
    await db.run("INSERT INTO feedback (paper_id, kind, anon_id, reader_id, created_at) VALUES ('c', 'thumbs_up', 'laptop', NULL, '2026-12-01T09:00:04.000Z')");
    await mergeAnonymousReaders(db);
    expect(await snapshot(db)).toEqual(once);
  });

  it("shows a hidden paper again when another browser's later thumbs-up wins, and keeps it hidden when the hide is later", async () => {
    const db = openSqlite(":memory:");
    let t = 0;
    const clock = () => new Date(Date.UTC(2026, 11, 1, 9, 0, t++));
    const before = createStore(db, clock);
    await before.migrate();
    await before.savePapers(["p5", "p6", "p7"].map(p));
    const [laptop, ipad] = [{ anonId: "laptop" }, { anonId: "ipad" }];
    await notForMe(before, laptop, "p5"); // hidden first ...
    await before.saveFeedback(ipad, "p5", "thumbs_up"); // ... then liked elsewhere: shown again
    await saveItem(before, ipad, "p6"); // saved first ...
    await notForMe(before, laptop, "p6"); // ... then Not for me elsewhere: hidden, still saved
    await notForMe(before, ipad, "p7"); // hidden on one browser only

    const store = createStore(db, clock, { personal: true });
    await store.migrate();
    const thumbs = (await store.listFeedback(me)).filter((f) => f.kind !== "save").sort((x, y) => x.paperId.localeCompare(y.paperId));
    expect(thumbs).toEqual([
      { paperId: "p5", kind: "thumbs_up" },
      { paperId: "p6", kind: "thumbs_down" },
      { paperId: "p7", kind: "thumbs_down" },
    ]);
    expect(await store.listHidden(me)).toEqual(["p6", "p7"]);
    expect((await store.listSaved(me)).map((s) => s.paper.id)).toEqual(["p6"]);
    // and again, with the browsers' rows put back as if the first run had stopped before deleting them
    const once = await snapshot(db);
    await db.run("INSERT INTO hidden_items (owner, paper_id, hidden_at) VALUES ('anon:laptop', 'p5', '2026-12-01T09:00:00.000Z')");
    await mergeAnonymousReaders(db);
    expect(await snapshot(db)).toEqual(once);
  });

  it("never lets a signed-in reader claim the personal reader's data", async () => {
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    await store.savePapers([p("a")]);
    await store.saveFeedback(me, "a", "save");
    const reader = await store.upsertReader("r@x.test");
    expect(await store.claimAnonymousFeedback(PERSONAL_ANON_ID, reader.id)).toBe(0);
    expect(await store.listFeedback(me)).toEqual([{ paperId: "a", kind: "save" }]);
  });

  it("runs only on a personal Radar, and still runs there after a hosted migrate", async () => {
    const { db, clock } = await twoBrowsers();
    await createStore(db, clock).migrate();
    expect((await db.query("SELECT id FROM schema_migrations WHERE id = 24")).length).toBe(0);
    expect(await createStore(db, clock).listSaved({ anonId: "laptop" })).toHaveLength(2);
    await createStore(db, clock, { personal: true }).migrate();
    expect((await db.query("SELECT id FROM schema_migrations WHERE id = 24")).length).toBe(1);
    expect(await createStore(db, clock).listSaved({ anonId: "laptop" })).toEqual([]);
  });

  it("keeps a reader's mix, and forgets it for the official one", async () => {
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    expect(await store.getMix(me)).toBeUndefined();
    await store.saveMix(me, "40,60");
    await store.saveMix(me, "10,20");
    expect(await store.getMix(me)).toBe("10,20");
    expect(await store.getMix({ anonId: "other" })).toBeUndefined();
    await store.saveMix(me, undefined);
    expect(await store.getMix(me)).toBeUndefined();
  });
});
