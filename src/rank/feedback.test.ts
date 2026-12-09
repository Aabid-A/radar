import { describe, expect, it } from "vitest";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import type { Item } from "@/store/types";
import { rankItems } from "./rank";

const item = (id: string, o: number): Item => ({
  paper: { id, title: id, authors: ["A"], abstract: "x", categories: ["cs.RO"], publishedAt: "2026-12-09T10:00:00Z", updatedAt: "2026-12-09T10:00:00Z", absUrl: "u", pdfUrl: null },
  judged: { opportunity: o, opportunityReason: "r", commercial: 3, commercialReason: "r", difficulty: 3, difficultyReason: "r", barriers: 1, barriersReason: "r" },
  citationCount: null,
  repos: [],
});

async function fresh() {
  const store = createStore(openSqlite(":memory:"));
  await store.migrate();
  return store;
}

describe("feedback store", () => {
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

  it("totals net thumbs over owners, ignoring saves", async () => {
    const store = await fresh();
    await store.saveFeedback({ anonId: "a" }, "p1", "thumbs_up");
    await store.saveFeedback({ anonId: "b" }, "p1", "thumbs_up");
    await store.saveFeedback({ anonId: "c" }, "p1", "thumbs_down");
    await store.saveFeedback({ anonId: "a" }, "p2", "save");
    expect(await store.feedbackTotals()).toEqual(new Map([["p1", 1]]));
  });
});

describe("ranking with feedback", () => {
  const items = [item("low", 3), item("high", 4)];
  it("lets thumbs up lift an item above a higher-scored one", () => {
    const up = new Map([["low", 8]]);
    expect(rankItems(items, 10, up, 0.5).map((i) => i.paper.id)).toEqual(["low", "high"]);
  });
  it("lets thumbs down sink an item", () => {
    expect(rankItems(items, 10, new Map([["high", -8]]), 0.5)[0]!.paper.id).toBe("low");
  });
  it("ignores feedback when the weight is 0", () => {
    expect(rankItems(items, 10, new Map([["low", 99]]), 0)[0]!.paper.id).toBe("high");
  });
  it("is unchanged without feedback", () => {
    expect(rankItems(items).map((i) => i.paper.id)).toEqual(["high", "low"]);
  });
});
