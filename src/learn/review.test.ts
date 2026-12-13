import { describe, expect, it } from "vitest";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import type { Judged } from "@/store/types";
import { addDays, answerCard, answerReview, dayOf, daysUntil, dueReviews, loadDueReviews, REVIEW_GAPS, type OpenedPaper } from "./review";

const at = (day: string, time = "09:00") => new Date(`${day}T${time}:00`);
const questions = (n: number) => Array.from({ length: n }, (_, i) => ({ question: `q${i}`, answer: `a${i}` }));
const opened = (paperId: string, day: string, n = 3): OpenedPaper => ({ paperId, openedAt: at(day).toISOString(), questions: questions(n) });

describe("days", () => {
  it("counts days on the Mac's calendar and across month ends", () => {
    expect(dayOf(at("2026-12-13", "23:30"))).toBe("2026-12-13");
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
  });
});

describe("dueReviews", () => {
  it("has nothing due on the day a paper was opened, and its questions the day after", () => {
    const papers = [opened("p", "2026-12-13")];
    expect(dueReviews(papers, [], new Set(), at("2026-12-13", "18:00"))).toEqual([]);
    expect(dueReviews(papers, [], new Set(), at("2026-12-14")).map((r) => [r.paperId, r.question, r.text, r.answer])).toEqual([
      ["p", 0, "q0", "a0"],
      ["p", 1, "q1", "a1"],
      ["p", 2, "q2", "a2"],
    ]);
  });

  it("shows at most three a day, one per paper first, the longest-waiting first", () => {
    const papers = [opened("new", "2026-12-12"), opened("old", "2026-12-01"), opened("mid", "2026-12-05")];
    const due = dueReviews(papers, [], new Set(), at("2026-12-14"));
    expect(due.map((r) => `${r.paperId}${r.question}`)).toEqual(["old0", "mid0", "new0"]);
  });

  it("counts answers given today against the three", () => {
    const papers = [opened("p", "2026-12-01", 5)];
    const now = at("2026-12-14", "12:00");
    const answered = answerCard(undefined, "p", 0, "got", at("2026-12-14", "08:00"));
    expect(dueReviews(papers, [answered], new Set(), now).map((r) => r.question)).toEqual([1, 2]);
    const three = [0, 1, 2].map((q) => answerCard(undefined, "p", q, "missed", at("2026-12-14", "08:00")));
    expect(dueReviews(papers, three, new Set(), now)).toEqual([]);
  });

  it("keeps the other questions shown when one is answered", () => {
    const papers = [opened("a", "2026-12-01"), opened("b", "2026-12-02", 1), opened("c", "2026-12-03", 1)];
    const now = at("2026-12-14", "12:00");
    expect(dueReviews(papers, [], new Set(), now).map((r) => `${r.paperId}${r.question}`)).toEqual(["a0", "b0", "c0"]);
    const answered = answerCard(undefined, "a", 0, "got", at("2026-12-14", "10:00"));
    expect(dueReviews(papers, [answered], new Set(), now).map((r) => `${r.paperId}${r.question}`)).toEqual(["b0", "c0"]);
  });

  it("leaves out papers marked Not for me", () => {
    const papers = [opened("kept", "2026-12-10"), opened("hidden", "2026-12-01")];
    expect(dueReviews(papers, [], new Set(["hidden"]), at("2026-12-14")).map((r) => r.paperId)).toEqual(["kept", "kept", "kept"]);
  });

  it("has nothing due when every question waits for a later day", () => {
    const papers = [opened("p", "2026-12-01", 1)];
    const card = answerCard(undefined, "p", 0, "got", at("2026-12-10"));
    expect(dueReviews(papers, [card], new Set(), at("2026-12-12"))).toEqual([]);
    expect(dueReviews(papers, [card], new Set(), at("2026-12-13"))).toHaveLength(1);
  });
});

describe("answerCard", () => {
  it("moves a question further out with each Got it in a row: 3, 7, 21, then 21 again", () => {
    const now = at("2026-12-14");
    let card = answerCard(undefined, "p", 0, "got", now);
    const gaps = [card.due];
    for (let i = 0; i < 3; i++) gaps.push((card = answerCard(card, "p", 0, "got", now)).due);
    expect(gaps).toEqual(["2026-12-17", "2026-12-21", "2027-01-04", "2027-01-04"]);
    expect(REVIEW_GAPS).toEqual([1, 3, 7, 21]);
  });

  it("brings a missed question back tomorrow and starts the gaps again", () => {
    const now = at("2026-12-14");
    const far = answerCard(answerCard(undefined, "p", 0, "got", now), "p", 0, "got", now);
    const missed = answerCard(far, "p", 0, "missed", now);
    expect(missed).toMatchObject({ step: 0, due: "2026-12-15" });
    expect(answerCard(missed, "p", 0, "got", now).due).toBe("2026-12-17");
  });
});

describe("daysUntil", () => {
  it("counts whole days on the Mac's calendar until a card comes back", () => {
    const now = at("2026-12-14", "23:00");
    expect(daysUntil(answerCard(undefined, "p", 0, "got", now), now)).toBe(3);
    expect(daysUntil(answerCard(undefined, "p", 0, "missed", now), now)).toBe(1);
  });
});

describe("loading and answering through the store", () => {
  const judged: Judged = { scale: 10, opportunity: 5, opportunityReason: "", commercial: 5, commercialReason: "", difficulty: 5, difficultyReason: "", barriers: 5, barriersReason: "" };
  const paper = (id: string) => ({ id, title: `Paper ${id}`, authors: [], abstract: "", categories: ["cs.CR"], publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: id, pdfUrl: null });
  const breakdown = { problem: "", keyIdea: "", steps: [], results: "", whyItMatters: "", keyTerms: [], questions: questions(3) };
  const owner = { anonId: "personal" };

  async function setUp(openedOn: string) {
    let clock = at(openedOn);
    const store = createStore(openSqlite(":memory:"), () => clock);
    await store.migrate();
    await store.savePapers([paper("read"), paper("unread"), paper("no-breakdown")]);
    for (const id of ["read", "unread", "no-breakdown"]) await store.saveScores(id, judged);
    await store.saveBreakdown("read", breakdown, 10);
    await store.saveBreakdown("unread", breakdown, 10);
    await store.recordOpening(owner, "read");
    await store.recordOpening(owner, "no-breakdown");
    return { store, setClock: (d: Date) => (clock = d) };
  }

  it("asks only about papers opened in the reader that have a breakdown", async () => {
    const { store } = await setUp("2026-12-13");
    const due = await loadDueReviews(store, owner, at("2026-12-14"));
    expect(due.map((r) => [r.paperId, r.title, r.question])).toEqual([
      ["read", "Paper read", 0],
      ["read", "Paper read", 1],
      ["read", "Paper read", 2],
    ]);
  });

  it("keeps the first opening when a paper is opened again", async () => {
    const { store, setClock } = await setUp("2026-12-13");
    setClock(at("2026-12-20"));
    await store.recordOpening(owner, "read");
    expect((await store.listOpenings(owner)).get("read")).toBe(at("2026-12-13").toISOString());
  });

  it("keeps an answer once, so a second press from another device changes nothing", async () => {
    const { store } = await setUp("2026-12-13");
    const now = at("2026-12-14");
    expect(await answerReview(store, owner, "read", 1, "got", now)).toMatchObject({ question: 1, due: "2026-12-17" });
    expect(await answerReview(store, owner, "read", 1, "got", now)).toBeUndefined();
    expect(await store.listReviewCards(owner)).toEqual([{ paperId: "read", question: 1, step: 1, due: "2026-12-17", reviewedAt: now.toISOString() }]);
    expect((await loadDueReviews(store, owner, now)).map((r) => r.question)).toEqual([0, 2]);
  });

  it("refuses an answer for a question that isn't due or doesn't exist", async () => {
    const { store } = await setUp("2026-12-13");
    expect(await answerReview(store, owner, "read", 0, "got", at("2026-12-13"))).toBeUndefined();
    expect(await answerReview(store, owner, "unread", 0, "got", at("2026-12-14"))).toBeUndefined();
    expect(await answerReview(store, owner, "read", 7, "got", at("2026-12-14"))).toBeUndefined();
    expect(await store.listReviewCards(owner)).toEqual([]);
  });

  it("drops a paper's questions once it is marked Not for me", async () => {
    const { store } = await setUp("2026-12-13");
    await store.hideItem(owner, "read");
    expect(await loadDueReviews(store, owner, at("2026-12-14"))).toEqual([]);
  });

  it("counts papers with marks as opened, from their first mark", async () => {
    const db = openSqlite(":memory:");
    await db.run("CREATE TABLE schema_migrations (id INTEGER PRIMARY KEY)");
    const store = createStore(db);
    // run the migrations up to marks, add a mark, then the rest
    const { MIGRATIONS } = await import("@/store/migrations");
    const before = MIGRATIONS.filter((m) => m.id < 30);
    for (const m of before) {
      for (const sql of typeof m.sql === "string" ? [m.sql] : m.sql) await db.run(sql);
      await db.run("INSERT INTO schema_migrations (id) VALUES (?)", [m.id]);
    }
    await db.run("INSERT INTO marks (owner, paper_id, id, page, kind, data, updated_at) VALUES ('anon:personal', 'p', 'b', 1, 'pen', '{}', '2026-12-05T10:00:00.000Z')");
    await db.run("INSERT INTO marks (owner, paper_id, id, page, kind, data, updated_at) VALUES ('anon:personal', 'p', 'a', 1, 'pen', '{}', '2026-12-02T10:00:00.000Z')");
    await store.migrate();
    expect(await store.listOpenings(owner)).toEqual(new Map([["p", "2026-12-02T10:00:00.000Z"]]));
  });
});
