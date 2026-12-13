import { describe, expect, it, vi } from "vitest";
import { createStore, openStoreFromEnv } from ".";
import { TODAY_VISIT_KEY } from "./types";

describe("store", () => {
  it("migrates idempotently", async () => {
    const { openSqlite } = await import("./sqlite");
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    await store.migrate();
    expect(await store.listPapers()).toEqual([]);
  });

  it("migrates a database that has duplicate feedback rows from before migration 12", async () => {
    const { openSqlite } = await import("./sqlite");
    const { MIGRATIONS } = await import("./migrations");
    const db = openSqlite(":memory:");
    await db.run("CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY)");
    for (const m of MIGRATIONS.filter((x) => x.id < 12)) {
      for (const stmt of Array.isArray(m.sql) ? m.sql : [m.sql]) await db.run(stmt);
      await db.run("INSERT INTO schema_migrations (id) VALUES (?)", [m.id]);
    }
    const ins = "INSERT INTO feedback (paper_id, kind, anon_id, reader_id, created_at) VALUES (?, ?, ?, NULL, ?)";
    await db.run(ins, ["p1", "save", "a1", "2026-01-02"]);
    await db.run(ins, ["p1", "save", "a1", "2026-01-01"]);
    await db.run(ins, ["p1", "save", "a2", "2026-01-03"]);
    await db.run(ins, ["p2", "save", null, "2026-01-04"]);
    await db.run(ins, ["p2", "save", null, "2026-01-05"]);
    await db.run("INSERT INTO readers (id, email, industries, created_at) VALUES ('r1', 'r@x.test', '[]', '2026-01-01')");
    await db.run(
      "INSERT INTO feedback (paper_id, kind, anon_id, reader_id, created_at) VALUES ('p3','save','a3','r1','2026-01-06')",
    );
    await db.run(ins, ["p3", "save", "a3", "2026-01-07"]);
    await createStore(db).migrate();
    const rows = await db.query("SELECT anon_id, created_at FROM feedback ORDER BY created_at");
    expect(rows).toEqual([
      { anon_id: "a1", created_at: "2026-01-01" },
      { anon_id: "a2", created_at: "2026-01-03" },
      { anon_id: null, created_at: "2026-01-04" },
      { anon_id: null, created_at: "2026-01-05" },
      { anon_id: "a3", created_at: "2026-01-06" },
    ]);
  });

  it("rejects an unknown DATABASE_URL", () => {
    expect(() => openStoreFromEnv("mysql://x")).toThrow("DATABASE_URL");
  });

  it("translates ? placeholders for Postgres", async () => {
    const { numbered } = await import("./postgres");
    expect(numbered("INSERT INTO t VALUES (?, ?)")).toBe("INSERT INTO t VALUES ($1, $2)");
  });
});

describe("listTaste", () => {
  it("counts each paper once, and a thumbs-down beats a save", async () => {
    const { openSqlite } = await import("./sqlite");
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    const p = (id: string) => ({ id, title: id, authors: [], abstract: "", categories: ["cs.CR"], publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: id, pdfUrl: null });
    await store.savePapers([p("a"), p("b"), p("c")]);
    const owner = { anonId: "anon-1" };
    await store.saveFeedback(owner, "a", "save");
    await store.saveFeedback(owner, "a", "thumbs_down");
    await store.saveFeedback(owner, "b", "save");
    await store.saveFeedback(owner, "b", "thumbs_up");
    await store.saveFeedback({ anonId: "someone-else" }, "c", "thumbs_up");
    const taste = await store.listTaste(owner);
    expect(taste.liked.map((x) => x.id)).toEqual(["b"]);
    expect(taste.disliked.map((x) => x.id)).toEqual(["a"]);
  });
});

describe("likedBeforeHiding", () => {
  it("gives the papers among those asked for that are saved, dropped or not, and no others", async () => {
    const { openSqlite } = await import("./sqlite");
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    const p = (id: string) => ({ id, title: id, authors: [], abstract: "", categories: ["cs.CR"], publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: id, pdfUrl: null });
    await store.savePapers([p("a"), p("b"), p("c"), p("d")]);
    const owner = { anonId: "anon-1" };
    for (const id of ["a", "b"]) {
      await store.saveFeedback(owner, id, "save");
      await store.saveFeedback(owner, id, "thumbs_down");
    }
    await store.updateSaved(owner, "b", { status: "dropped" });
    await store.saveFeedback(owner, "c", "thumbs_down"); // only a thumb: the press left nothing to tell
    await store.saveFeedback({ anonId: "someone-else" }, "d", "save");
    expect((await store.likedBeforeHiding(owner, ["a", "b", "c", "d"])).map((x) => x.id).sort()).toEqual(["a", "b"]);
    expect(await store.likedBeforeHiding(owner, [])).toEqual([]);
  });
});

describe("what's new", () => {
  const judged = { opportunity: 3, opportunityReason: "r", commercial: 3, commercialReason: "r", difficulty: 3, difficultyReason: "r", barriers: 3, barriersReason: "r" , scale: 5 as const};
  const p = (id: string) => ({ id, title: id, authors: [], abstract: "", categories: ["cs.CR"], publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: id, pdfUrl: null });

  it("gives items their judged time and filters by it", async () => {
    const { openSqlite } = await import("./sqlite");
    let clock = new Date("2026-12-01T09:00:00Z");
    const store = createStore(openSqlite(":memory:"), () => clock);
    await store.migrate();
    await store.savePapers([p("old"), p("fresh")]);
    await store.saveScores("old", judged);
    clock = new Date("2026-12-02T09:00:00Z");
    await store.saveScores("fresh", judged);
    const all = await store.listItems({ categories: ["cs.CR"] });
    expect(Object.fromEntries(all.map((i) => [i.paper.id, i.judgedAt]))).toEqual({ old: "2026-12-01T09:00:00.000Z", fresh: "2026-12-02T09:00:00.000Z" });
    const after = await store.listItems({ categories: ["cs.CR"], judgedAfter: "2026-12-01T09:00:00.000Z" });
    expect(after.map((i) => i.paper.id)).toEqual(["fresh"]);
  });

  it("lists one item by paper id", async () => {
    const { openSqlite } = await import("./sqlite");
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    await store.savePapers([p("a"), p("b"), p("unjudged")]);
    await store.saveScores("a", judged);
    await store.saveScores("b", judged);
    expect((await store.listItems({ paperId: "b" })).map((i) => i.paper.id)).toEqual(["b"]);
    expect(await store.listItems({ paperId: "unjudged" })).toEqual([]);
  });

  it("keeps one visit record per owner and industry", async () => {
    const { openSqlite } = await import("./sqlite");
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    const anon = { anonId: "a1" };
    const reader = { readerId: "a1" };
    expect((await store.listVisits(anon)).size).toBe(0);
    await store.saveVisit(anon, "security", { seenBefore: null, lastSeen: "2026-12-01T09:00:00.000Z" });
    await store.saveVisit(anon, "security", { seenBefore: "2026-12-01T09:00:00.000Z", lastSeen: "2026-12-02T09:00:00.000Z" });
    await store.saveVisit(anon, "fintech", { seenBefore: null, lastSeen: "2026-12-02T10:00:00.000Z" });
    await store.saveVisit(reader, "security", { seenBefore: null, lastSeen: "2026-12-03T09:00:00.000Z" });
    expect(Object.fromEntries(await store.listVisits(anon))).toEqual({
      security: { seenBefore: "2026-12-01T09:00:00.000Z", lastSeen: "2026-12-02T09:00:00.000Z" },
      fintech: { seenBefore: null, lastSeen: "2026-12-02T10:00:00.000Z" },
    });
    expect([...(await store.listVisits(reader))]).toEqual([["security", { seenBefore: null, lastSeen: "2026-12-03T09:00:00.000Z" }]]);
  });
});

describe("saved workspace", () => {
  const p = (id: string, title = id) => ({ id, title, authors: [], abstract: "", categories: ["cs.CR"], publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: id, pdfUrl: null });
  const open = async () => {
    const { openSqlite } = await import("./sqlite");
    let t = 0;
    const store = createStore(openSqlite(":memory:"), () => new Date(Date.UTC(2026, 11, 1, 9, 0, t++)));
    await store.migrate();
    await store.savePapers([p("a"), p("b"), p("c")]);
    return store;
  };

  it("lists saves newest first, with notes and status defaulting to exploring", async () => {
    const store = await open();
    const me = { anonId: "me" };
    await store.saveFeedback(me, "a", "save");
    await store.saveFeedback(me, "b", "save");
    await store.saveFeedback(me, "c", "thumbs_up");
    expect(await store.updateSaved(me, "a", { note: "Try with the CI scanner" })).toBe(true);
    expect(await store.updateSaved(me, "a", { status: "building" })).toBe(true);
    const saved = await store.listSaved(me);
    expect(saved.map((s) => [s.paper.id, s.note, s.status])).toEqual([
      ["b", "", "exploring"],
      ["a", "Try with the CI scanner", "building"],
    ]);
    expect(await store.listSaved({ anonId: "someone-else" })).toEqual([]);
  });

  it("keeps no note for a paper that isn't saved, and unsaving deletes it", async () => {
    const store = await open();
    const me = { anonId: "me" };
    expect(await store.updateSaved(me, "a", { note: "x" })).toBe(false);
    await store.saveFeedback(me, "a", "save");
    await store.updateSaved(me, "a", { note: "x", status: "dropped" });
    await store.removeFeedback(me, "a", "save");
    await store.saveFeedback(me, "a", "save");
    expect((await store.listSaved(me)).map((s) => [s.note, s.status])).toEqual([["", "exploring"]]);
  });

  it("counts a dropped save as neither liked nor disliked, but keeps a thumb", async () => {
    const store = await open();
    const me = { anonId: "me" };
    for (const id of ["a", "b", "c"]) await store.saveFeedback(me, id, "save");
    await store.saveFeedback(me, "b", "thumbs_up");
    await store.updateSaved(me, "a", { status: "dropped" });
    await store.updateSaved(me, "b", { status: "dropped" });
    const taste = await store.listTaste(me);
    expect(taste.liked.map((x) => x.id)).toEqual(["b", "c"]);
    expect(taste.disliked).toEqual([]);
  });

  it("moves notes to the reader on sign-in; the reader's own note wins", async () => {
    const store = await open();
    const anon = { anonId: "anon" };
    const reader = { readerId: (await store.upsertReader("r@x.test")).id };
    await store.saveFeedback(anon, "a", "save");
    await store.saveFeedback(anon, "b", "save");
    await store.updateSaved(anon, "a", { note: "anon a" });
    await store.updateSaved(anon, "b", { note: "anon b" });
    await store.saveFeedback(reader, "b", "save");
    await store.updateSaved(reader, "b", { note: "reader b" });
    await store.claimAnonymousFeedback("anon", reader.readerId);
    expect(Object.fromEntries((await store.listSaved(reader)).map((s) => [s.paper.id, s.note]))).toEqual({ a: "anon a", b: "reader b" });
    expect(await store.listSaved(anon)).toEqual([]);
  });

  it("leaves the Today visits older versions stored out of the industry visits", async () => {
    const { openSqlite } = await import("./sqlite");
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    const anon = { anonId: "a1" };
    await store.saveVisit(anon, TODAY_VISIT_KEY, { seenBefore: null, lastSeen: "2026-12-01T09:00:00.000Z" });
    await store.saveVisit(anon, "security", { seenBefore: null, lastSeen: "2026-12-05T09:00:00.000Z" });
    expect([...(await store.listVisits(anon)).keys()]).toEqual(["security"]);
  });

  it("gives the time of the latest judging, none before the first", async () => {
    const { openSqlite } = await import("./sqlite");
    let clock = new Date("2026-12-01T06:00:00.000Z");
    const store = createStore(openSqlite(":memory:"), () => clock);
    await store.migrate();
    expect(await store.latestJudgedAt()).toBeUndefined();
    const p = (id: string) => ({ id, title: id, authors: [], abstract: "", categories: ["cs.CR"], publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: id, pdfUrl: null });
    await store.savePapers([p("a"), p("b")]);
    const judged = { opportunity: 3, opportunityReason: "o", commercial: 3, commercialReason: "c", difficulty: 3, difficultyReason: "d", barriers: 3, barriersReason: "b" , scale: 5 as const};
    await store.saveScores("a", judged);
    clock = new Date("2026-12-02T06:31:00.000Z");
    await store.saveScores("b", judged);
    expect(await store.latestJudgedAt()).toBe("2026-12-02T06:31:00.000Z");
  });

  it("lists the papers hidden after a time", async () => {
    const { openSqlite } = await import("./sqlite");
    let clock = new Date("2026-12-01T06:00:00.000Z");
    const store = createStore(openSqlite(":memory:"), () => clock);
    await store.migrate();
    const owner = { anonId: "a1" };
    await store.hideItem(owner, "early");
    clock = new Date("2026-12-02T06:00:00.000Z");
    await store.hideItem(owner, "late");
    expect(await store.listHidden(owner)).toEqual(["early", "late"]);
    expect(await store.listHidden(owner, "2026-12-01T12:00:00.000Z")).toEqual(["late"]);
    expect(await store.listHidden({ anonId: "other" }, "2026-12-01T12:00:00.000Z")).toEqual([]);
  });

  it("keeps the time of a thumbs-down given again, and lists the ones given after a time", async () => {
    const { openSqlite } = await import("./sqlite");
    let clock = new Date("2026-12-01T06:00:00.000Z");
    const store = createStore(openSqlite(":memory:"), () => clock);
    await store.migrate();
    const owner = { anonId: "a1" };
    await store.saveFeedback(owner, "old", "thumbs_down");
    await store.saveFeedback(owner, "flip", "thumbs_down");
    clock = new Date("2026-12-02T06:00:00.000Z");
    await store.saveFeedback(owner, "old", "thumbs_down");
    await store.saveFeedback(owner, "flip", "thumbs_up");
    await store.saveFeedback(owner, "flip", "thumbs_down");
    await store.saveFeedback(owner, "new", "thumbs_down");
    expect(await store.thumbsDownSince(owner, "2026-12-01T12:00:00.000Z")).toEqual(["flip", "new"]);
    expect((await store.listFeedback(owner)).filter((f) => f.paperId === "old")).toEqual([{ paperId: "old", kind: "thumbs_down" }]);
  });
});

describe("score scales", () => {
  const onFive = { opportunity: 4, opportunityReason: "old o", commercial: 3, commercialReason: "old c", difficulty: 2, difficultyReason: "old d", barriers: 1, barriersReason: "old b", scale: 5 as const };
  const onTen = { opportunity: 9, opportunityReason: "new o", commercial: 6, commercialReason: "new c", difficulty: 3, difficultyReason: "new d", barriers: 2, barriersReason: "new b", scale: 10 as const };
  const p = (id: string, day: number, categories = ["cs.CR"]) => ({ id, title: id, authors: [], abstract: "", categories, publishedAt: `2026-12-0${day}T00:00:00Z`, updatedAt: "2026-12-01T00:00:00Z", absUrl: id, pdfUrl: null });
  const open = async (clock = () => new Date("2026-12-05T09:00:00Z")) => {
    const { openSqlite } = await import("./sqlite");
    const db = openSqlite(":memory:");
    const store = createStore(db, clock);
    await store.migrate();
    return { db, store };
  };

  it("reads scores stored before scales were recorded as 1-5", async () => {
    const { db, store } = await open();
    await store.savePapers([p("a", 1)]);
    await db.run(
      `INSERT INTO paper_scores (paper_id, opportunity, opportunity_reason, commercial, commercial_reason, difficulty, difficulty_reason,
         barriers, barriers_reason, judged_at) VALUES ('a', 4, 'o', 3, 'c', 2, 'd', 1, 'b', '2026-12-01T00:00:00Z')`,
    );
    expect((await store.listItems())[0]!.judged).toMatchObject({ scale: 5, opportunity: 4 });
  });

  it("keeps each paper's scale, so old and new scores come back marked", async () => {
    const { store } = await open();
    await store.savePapers([p("old", 1), p("new", 2)]);
    await store.saveScores("old", onFive);
    await store.saveScores("new", onTen);
    expect(Object.fromEntries((await store.listItems()).map((i) => [i.paper.id, i.judged.scale]))).toEqual({ old: 5, new: 10 });
  });

  it("lists papers to judge again: below the scale, newest first, in the given categories, with a count", async () => {
    const { store } = await open();
    await store.savePapers([p("a", 1), p("b", 3), p("c", 2), p("done", 4), p("unjudged", 5), p("elsewhere", 6, ["q-bio.GN"])]);
    for (const id of ["a", "b", "c", "elsewhere"]) await store.saveScores(id, onFive);
    await store.saveScores("done", onTen);
    expect((await store.listPapersToRejudge(10, 10, ["cs.CR"])).map((x) => x.id)).toEqual(["b", "c", "a"]);
    expect((await store.listPapersToRejudge(10, 2, ["cs.CR"])).map((x) => x.id)).toEqual(["b", "c"]);
    expect(await store.countPapersToRejudge(10, ["cs.CR"])).toBe(3);
    expect(await store.countPapersToRejudge(10)).toBe(4);
  });

  it("replaces scores judged again in place, keeping when the paper was first judged", async () => {
    let now = new Date("2026-12-01T09:00:00Z");
    const { store } = await open(() => now);
    await store.savePapers([p("a", 1)]);
    await store.saveScores("a", onFive);
    now = new Date("2026-12-05T09:00:00Z");
    expect(await store.saveRejudged("a", onTen)).toBe(true);
    const [item] = await store.listItems();
    expect(item!.judged).toEqual(onTen);
    expect(item!.judgedAt).toBe("2026-12-01T09:00:00.000Z");
    expect(await store.latestJudgedAt()).toBe("2026-12-01T09:00:00.000Z");
    expect(await store.countPapersToRejudge(10)).toBe(0);
  });

  it("stores nothing for a paper with no scores", async () => {
    const { store } = await open();
    await store.savePapers([p("a", 1)]);
    expect(await store.saveRejudged("a", onTen)).toBe(false);
    expect(await store.listItems()).toEqual([]);
  });

  it("reads a briefing published before scales were recorded as 1-5", async () => {
    const { db, store } = await open();
    const frozen = { paper: p("a", 1), judged: { ...onFive, scale: undefined }, citationCount: null, repos: [], rank: 1, combined: 10 };
    await db.run("INSERT INTO briefings (industry, week, items, candidates, published_at) VALUES ('security', '2026-11-30', ?, '[]', '2026-12-01T00:00:00Z')", [JSON.stringify([frozen])]);
    expect((await store.getBriefing("security", "2026-11-30"))!.items[0]!.judged.scale).toBe(5);
  });
  it("skips and logs a stored score on any scale other than 5 or 10, rather than reading it as 1-5 or failing the list", async () => {
    const { db, store } = await open();
    await store.savePapers([p("a", 1), p("b", 2)]);
    await store.saveScores("a", onTen);
    await store.saveScores("b", onTen);
    await db.run("UPDATE paper_scores SET scale = 7 WHERE paper_id = 'a'");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect((await store.listItems()).map((i) => i.paper.id)).toEqual(["b"]);
      expect(warn).toHaveBeenCalledWith("Skipped paper a: Unknown score scale 7: scores are stored on 5 or 10");
    } finally {
      warn.mockRestore();
    }
  });

  it("skips and logs a briefing paper whose scores name an unknown scale", async () => {
    const { db, store } = await open();
    const frozen = (id: string, scale: unknown) => ({ paper: p(id, 1), judged: { ...onFive, scale }, citationCount: null, repos: [], rank: 1, combined: 10 });
    await db.run("INSERT INTO briefings (industry, week, items, candidates, published_at) VALUES ('security', '2026-11-30', ?, '[]', '2026-12-01T00:00:00Z')", [
      JSON.stringify([frozen("bad", 100), frozen("good", 5)]),
    ]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect((await store.getBriefing("security", "2026-11-30"))!.items.map((i) => i.paper.id)).toEqual(["good"]);
      expect(warn).toHaveBeenCalledWith("Skipped paper bad: Unknown score scale 100: scores are stored on 5 or 10");
    } finally {
      warn.mockRestore();
    }
  });
});

describe("meaning vectors", () => {
  const scores = { opportunity: 4, opportunityReason: "r", commercial: 3, commercialReason: "r", difficulty: 2, difficultyReason: "r", barriers: 1, barriersReason: "r" , scale: 5 as const};
  const p = (id: string) => ({ id, title: id, authors: [], abstract: "", categories: ["cs.CR"], publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: id, pdfUrl: null });

  it("keeps a vector as compact text and reads it back at 32-bit precision", async () => {
    const { packVector, unpackVector } = await import(".");
    const v = [0.6, -0.8, 1e-3];
    expect(packVector(v)).toHaveLength(16);
    expect([...unpackVector(packVector(v))]).toEqual([...Float32Array.from(v)]);
  });

  it("reads many papers' vectors in one go, only the given model's, and replaces a paper's vector", async () => {
    const { openSqlite } = await import("./sqlite");
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    await store.savePapers(["a", "b", "c"].map(p));
    for (const id of ["a", "b", "c"]) await store.saveScores(id, scores);
    await store.saveVector("a", "m1", [1, 0]);
    await store.saveVector("b", "m1", [0, 1]);
    await store.saveVector("c", "m2", [1, 0]);
    expect([...(await store.listVectors("m1")).keys()].sort()).toEqual(["a", "b"]);
    expect([...(await store.listVectors("m1", ["b", "c"])).keys()]).toEqual(["b"]);
    expect((await store.listVectors("m1", [])).size).toBe(0);
    expect((await store.listPapersToEmbed("m1", 10)).map((x) => x.id)).toEqual(["c"]);
    await store.saveVector("c", "m1", [0, 1]);
    expect(await store.countPapersToEmbed("m1")).toBe(0);
    expect((await store.listVectors("m2")).size).toBe(0);
  });
});

describe("marks", () => {
  const owner = { anonId: "personal" };
  const stroke = (id: string, page: number) => ({ id, page, kind: "pen" as const, colour: "ink" as const, size: 2, points: [[1, 2, 0.5]] as [number, number, number][] });

  it("keeps marks per paper and owner, by page then id, and applies removes and replacements", async () => {
    const { openSqlite } = await import("./sqlite");
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    await store.saveMarks(owner, "p1", { add: [stroke("b", 2), stroke("c", 1), stroke("a", 1)], remove: [] });
    await store.saveMarks(owner, "p2", { add: [stroke("a", 1)], remove: [] });
    await store.saveMarks({ anonId: "other" }, "p1", { add: [stroke("z", 1)], remove: [] });
    expect((await store.listMarks(owner, "p1")).map((m) => m.id)).toEqual(["a", "c", "b"]);

    await store.saveMarks(owner, "p1", { add: [{ ...stroke("c", 1), colour: "red" }], remove: ["a", "never-stored"] });
    const marks = await store.listMarks(owner, "p1");
    expect(marks).toEqual([{ ...stroke("c", 1), colour: "red" }, stroke("b", 2)]);
    expect(await store.listMarks(owner, "p2")).toEqual([stroke("a", 1)]);
  });

  it("keeps a note's spot and text beside the strokes, and replaces it when edited", async () => {
    const { openSqlite } = await import("./sqlite");
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    const note = { id: "n", page: 1, kind: "note" as const, x: 300.5, y: 120.25, text: "Check eq. 3 against\nthe appendix 👀" };
    await store.saveMarks(owner, "p1", { add: [stroke("a", 1), note], remove: [] });
    expect(await store.listMarks(owner, "p1")).toEqual([stroke("a", 1), note]);
    await store.saveMarks(owner, "p1", { add: [{ ...note, text: "Edited" }], remove: [] });
    expect(await store.listMarks(owner, "p1")).toEqual([stroke("a", 1), { ...note, text: "Edited" }]);
  });

  it("keeps a text highlight's lines, colour and words by position on the page, and its new colour when changed", async () => {
    const { openSqlite } = await import("./sqlite");
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    const highlight = {
      id: "h",
      page: 2,
      kind: "text-highlight" as const,
      colour: "yellow" as const,
      rects: [
        [210.5, 700.25, 96, 10.4],
        [316, 92.75, 80.12, 10.4],
      ] as [number, number, number, number][],
      text: "the end of one column and the start of the next",
    };
    await store.saveMarks(owner, "p1", { add: [stroke("a", 2), highlight], remove: [] });
    expect(await store.listMarks(owner, "p1")).toEqual([stroke("a", 2), highlight]);
    await store.saveMarks(owner, "p1", { add: [{ ...highlight, colour: "green" }], remove: [] });
    expect(await store.listMarks(owner, "p1")).toEqual([stroke("a", 2), { ...highlight, colour: "green" }]);
  });

  it("skips a stored row that is no longer a valid mark", async () => {
    const { openSqlite } = await import("./sqlite");
    const db = openSqlite(":memory:");
    const store = createStore(db);
    await store.migrate();
    await store.saveMarks(owner, "p1", { add: [stroke("a", 1)], remove: [] });
    await db.run("INSERT INTO marks (owner, paper_id, id, page, kind, data, updated_at) VALUES ('anon:personal', 'p1', 'b', 1, 'laser', '{}', 'x')");
    expect((await store.listMarks(owner, "p1")).map((m) => m.id)).toEqual(["a"]);
  });

  it("skips and logs a row whose data isn't JSON, so one bad row can't break a paper", async () => {
    const { openSqlite } = await import("./sqlite");
    const db = openSqlite(":memory:");
    const store = createStore(db);
    await store.migrate();
    await store.saveMarks(owner, "p1", { add: [stroke("a", 1)], remove: [] });
    await db.run("INSERT INTO marks (owner, paper_id, id, page, kind, data, updated_at) VALUES ('anon:personal', 'p1', 'b', 1, 'pen', '{not json', 'x')");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await store.listMarks(owner, "p1")).map((m) => m.id)).toEqual(["a"]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("b"));
    warn.mockRestore();
  });
});

describe("breakdowns", () => {
  const p = (id: string) => ({ id, title: id, authors: [], abstract: "", categories: ["cs.CR"], publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: id, pdfUrl: null });
  const breakdown = (problem: string) => ({ problem, keyIdea: "k", steps: [{ title: "s", explanation: "e", place: { page: 2, quote: "A quote on page two." } }], results: "r", whyItMatters: "w", keyTerms: [{ term: "t", explanation: "e", place: null }], questions: [{ question: "q", answer: "a" }] });

  it("keeps a paper's breakdown once: a second one is refused and the first stays", async () => {
    const { openSqlite } = await import("./sqlite");
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    await store.savePapers(["a", "b"].map(p));
    expect(await store.getBreakdown("a")).toBeUndefined();
    expect(await store.saveBreakdown("a", breakdown("first"), 12)).toBe(true);
    expect(await store.saveBreakdown("a", breakdown("second"), 9)).toBe(false);
    expect(await store.getBreakdown("a")).toEqual({ paperId: "a", breakdown: breakdown("first"), pages: 12, madeAt: expect.any(String) });
    expect(await store.listBreakdownIds()).toEqual(new Set(["a"]));
  });

  it("counts the runs a paper's breakdown failed on", async () => {
    const { openSqlite } = await import("./sqlite");
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    await store.savePapers(["a", "b"].map(p));
    expect(await store.listBreakdownFailures()).toEqual(new Map());
    expect(await store.recordBreakdownFailure("a")).toBe(1);
    expect(await store.recordBreakdownFailure("a")).toBe(2);
    expect(await store.recordBreakdownFailure("b")).toBe(1);
    expect(await store.listBreakdownFailures()).toEqual(new Map([["a", 2], ["b", 1]]));
    expect(await store.getBreakdownFailures("a")).toBe(2);
    expect(await store.getBreakdownFailures("c")).toBe(0);
  });

  it("keeps which papers have no PDF to make a breakdown from", async () => {
    const { openSqlite } = await import("./sqlite");
    const store = createStore(openSqlite(":memory:"));
    await store.migrate();
    await store.savePapers(["a", "b"].map(p));
    expect(await store.hasNoPdf("a")).toBe(false);
    await store.recordNoPdf("a");
    await store.recordNoPdf("a");
    expect(await store.hasNoPdf("a")).toBe(true);
    expect(await store.hasNoPdf("b")).toBe(false);
  });
});
