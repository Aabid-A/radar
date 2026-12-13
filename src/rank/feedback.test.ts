import { describe, expect, it } from "vitest";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import type { Item } from "@/store/types";
import { keepNote, notForMe, saveItem, undoNotForMe } from "./feedback";
import { RANK_CONFIG } from "@/config/industries";
import { rankItems } from "./rank";

const item = (id: string, o: number): Item => ({
  paper: { id, title: id, authors: ["A"], abstract: "x", categories: ["cs.RO"], publishedAt: "2026-12-09T10:00:00Z", updatedAt: "2026-12-09T10:00:00Z", absUrl: "u", pdfUrl: null },
  judged: { opportunity: o, opportunityReason: "r", commercial: 3, commercialReason: "r", difficulty: 3, difficultyReason: "r", barriers: 1, barriersReason: "r" , scale: 5 as const},
  citationCount: null,
  repos: [],
});

async function fresh() {
  const store = createStore(openSqlite(":memory:"));
  await store.migrate();
  return store;
}

describe("feedback store", () => {
  it("keeps one thumb when up and down arrive at the same time", async () => {
    const store = await fresh();
    const me = { anonId: "a1" };
    await Promise.all([store.saveFeedback(me, "p1", "thumbs_up"), store.saveFeedback(me, "p1", "thumbs_down")]);
    expect((await store.listFeedback(me)).filter((f) => f.kind.startsWith("thumbs"))).toHaveLength(1);
  });

  it("keeps one thumb per paper and one save", async () => {
    const store = await fresh();
    const me = { anonId: "a" };
    await store.saveFeedback(me, "p1", "thumbs_up");
    await store.saveFeedback(me, "p1", "thumbs_up");
    await store.saveFeedback(me, "p1", "thumbs_down");
    await store.saveFeedback(me, "p1", "save");
    await store.saveFeedback(me, "p1", "save");
    const kinds = (await store.listFeedback(me)).map((f) => f.kind).sort();
    expect(kinds).toEqual(["save", "thumbs_down"]);
  });

  it("removes a save for the owner only", async () => {
    const store = await fresh();
    await store.saveFeedback({ anonId: "a" }, "p1", "save");
    await store.saveFeedback({ anonId: "b" }, "p1", "save");
    await store.removeFeedback({ anonId: "a" }, "p1", "save");
    expect(await store.listFeedback({ anonId: "a" })).toEqual([]);
    expect(await store.listFeedback({ anonId: "b" })).toHaveLength(1);
  });

  it("totals net thumbs over signed-in readers, ignoring saves and anonymous browsers", async () => {
    const store = await fresh();
    const [a, b, c] = await Promise.all(["a@x.co", "b@x.co", "c@x.co"].map((e) => store.upsertReader(e)));
    await store.saveFeedback({ readerId: a!.id }, "p1", "thumbs_up");
    await store.saveFeedback({ readerId: b!.id }, "p1", "thumbs_up");
    await store.saveFeedback({ readerId: c!.id }, "p1", "thumbs_down");
    await store.saveFeedback({ readerId: a!.id }, "p2", "save");
    for (let n = 0; n < 5; n++) await store.saveFeedback({ anonId: `bot${n}` }, "p1", "thumbs_up");
    expect(await store.feedbackTotals()).toEqual(new Map([["p1", 1]]));
  });

  it("keeps the reader's thumb when an anonymous one clashes at sign-in", async () => {
    const store = await fresh();
    const r = await store.upsertReader("a@x.co");
    await store.saveFeedback({ readerId: r.id }, "p1", "thumbs_up");
    await store.saveFeedback({ anonId: "x" }, "p1", "thumbs_down");
    await store.saveFeedback({ anonId: "x" }, "p2", "save");
    await store.claimAnonymousFeedback("x", r.id);
    expect((await store.listFeedback({ readerId: r.id })).map((f) => `${f.paperId}:${f.kind}`).sort()).toEqual(["p1:thumbs_up", "p2:save"]);
  });
});

describe("save and not for me", () => {
  const kinds = async (store: Awaited<ReturnType<typeof fresh>>, me: { anonId: string }) => (await store.listFeedback(me)).map((f) => f.kind).sort();

  it("saves with one thumbs-up, however often it is pressed", async () => {
    const store = await fresh();
    const me = { anonId: "a" };
    await saveItem(store, me, "p1");
    await saveItem(store, me, "p1");
    expect(await kinds(store, me)).toEqual(["save", "thumbs_up"]);
  });

  it("hides with a thumbs-down, and undo restores it", async () => {
    const store = await fresh();
    const me = { anonId: "a" };
    await store.saveFeedback(me, "p1", "thumbs_up");
    await notForMe(store, me, "p1");
    await notForMe(store, me, "p1");
    expect(await kinds(store, me)).toEqual(["thumbs_down"]);
    expect(await store.listHidden(me)).toEqual(["p1"]);
    await undoNotForMe(store, me, "p1");
    expect(await kinds(store, me)).toEqual([]);
    expect(await store.listHidden(me)).toEqual([]);
  });

  it("keeps hidden items per owner and moves them to the reader on sign-in", async () => {
    const store = await fresh();
    const reader = { readerId: (await store.upsertReader("r@x.test")).id };
    await notForMe(store, { anonId: "a" }, "p1");
    expect(await store.listHidden({ anonId: "b" })).toEqual([]);
    await store.claimAnonymousFeedback("a", reader.readerId);
    expect(await store.listHidden(reader)).toEqual(["p1"]);
    expect(await store.listHidden({ anonId: "a" })).toEqual([]);
  });

  it("shows a hidden paper again when it is saved", async () => {
    const store = await fresh();
    const me = { anonId: "a" };
    await notForMe(store, me, "p1");
    await saveItem(store, me, "p1");
    expect(await store.listHidden(me)).toEqual([]);
    expect(await kinds(store, me)).toEqual(["save", "thumbs_up"]);
  });
});

describe("notes", () => {
  const withPaper = async () => {
    const store = await fresh();
    await store.savePapers([item("p1", 3).paper]);
    return store;
  };

  it("saves an unsaved paper as exploring when a note is written on it", async () => {
    const store = await withPaper();
    const me = { anonId: "a" };
    expect(await keepNote(store, me, "p1", "try it on our logs")).toEqual({ stored: true, newlySaved: true });
    const [saved] = await store.listSaved(me);
    expect([saved?.paper.id, saved?.note, saved?.status]).toEqual(["p1", "try it on our logs", "exploring"]);
    expect((await store.listFeedback(me)).map((f) => f.kind).sort()).toEqual(["save", "thumbs_up"]);
  });

  it("changes the note on a saved paper and keeps its status", async () => {
    const store = await withPaper();
    const me = { anonId: "a" };
    await saveItem(store, me, "p1");
    await store.updateSaved(me, "p1", { status: "building" });
    expect(await keepNote(store, me, "p1", "first")).toEqual({ stored: true, newlySaved: false });
    await keepNote(store, me, "p1", "");
    const [saved] = await store.listSaved(me);
    expect([saved?.note, saved?.status]).toEqual(["", "building"]);
  });

  it("does not save a paper for a blank note", async () => {
    const store = await fresh();
    const me = { anonId: "a" };
    expect(await keepNote(store, me, "p1", "  ")).toEqual({ stored: false, newlySaved: false });
    expect(await store.listFeedback(me)).toEqual([]);
  });
});

describe("ranking with feedback", () => {
  const items = [item("low", 3), item("high", 4)];
  it("lets thumbs up lift an item above a higher-scored one", () => {
    const up = new Map([["low", 8]]);
    expect(rankItems(items, 10, up, RANK_CONFIG.feedbackWeight).map((i) => i.paper.id)).toEqual(["low", "high"]);
  });
  it("lets thumbs down sink an item", () => {
    expect(rankItems(items, 10, new Map([["high", -8]]), RANK_CONFIG.feedbackWeight)[0]!.paper.id).toBe("low");
  });
  it("ignores feedback when the weight is 0", () => {
    expect(rankItems(items, 10, new Map([["low", 99]]), 0)[0]!.paper.id).toBe("high");
  });
  it("is unchanged without feedback", () => {
    expect(rankItems(items).map((i) => i.paper.id)).toEqual(["high", "low"]);
  });
});
