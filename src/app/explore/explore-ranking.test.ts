import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PERSONAL_OWNER } from "@/app/feedback/owner";
import { loadReactions } from "@/app/feedback/reactions";
import { rowFacts } from "@/app/today-view";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import type { Store } from "@/store/types";
import { exploreRanking, loadListReader, loadExploreScore } from "./explore-ranking";
import { MAX_ROWS, PAGE_SIZE, weightsOf } from "./explore-view";
import { parseMix } from "@/rank/mix";
import { notForMe, saveItem } from "@/rank/feedback";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));

const now = new Date("2026-12-12T12:00:00Z");
const TOPICS = ["prompt injection agents", "protein folding", "stablecoin fraud detection", "code review automation", "speech recognition"];
const id = (n: number) => `2612.${String(n).padStart(5, "0")}`;
const COUNT = 260; // more than Explore's longest page

/** A store of papers on a few topics, with every mix of scores, so boosts depend on which papers are compared. */
async function open(): Promise<Store> {
  const store = createStore(openSqlite(":memory:"), () => now, { personal: true });
  await store.migrate();
  await store.savePapers(
    Array.from({ length: COUNT }, (_, n) => ({
      id: id(n), title: `${TOPICS[n % 5]} part ${n % 13}`, authors: [], abstract: `${TOPICS[(n * 7) % 5]} with ${TOPICS[(n * 3) % 5]} study${n % 11} bench${n % 17}`,
      categories: ["cs.CR"], publishedAt: "2026-12-09T00:00:00Z", updatedAt: "2026-12-09T00:00:00Z", absUrl: "x", pdfUrl: null,
    })),
  );
  for (let n = 0; n < COUNT; n++) {
    await store.saveScores(id(n), {
      opportunity: (n % 5) + 1, opportunityReason: "o", commercial: ((n * 3) % 5) + 1, commercialReason: "c",
      difficulty: ((n >> 2) % 5) + 1, difficultyReason: "d", barriers: ((n >> 3) % 5) + 1, barriersReason: "b", scale: 5 as const,
    });
  }
  return store;
}

/** The rows Explore shows with no filters (all industries, all time) and `limit` rows, with their scores. */
async function exploreRows(store: Store, limit: number) {
  const mix = parseMix(await store.getMix(PERSONAL_OWNER));
  const reader = await loadListReader(store, PERSONAL_OWNER, await loadReactions(store, PERSONAL_OWNER), mix, now);
  return exploreRanking(await store.listItems(), reader, limit)
    .rows.slice(0, limit)
    .map((r) => ({ id: r.item.paper.id, undo: r.undo, score: rowFacts(r.item, weightsOf(mix)).score }));
}

const paperScore = async (store: Store, paperId: string) => loadExploreScore(store, PERSONAL_OWNER, await loadReactions(store, PERSONAL_OWNER), paperId, now);

describe("the paper page's score and Explore's", () => {
  beforeEach(() => vi.stubEnv("RADAR_MODE", "personal"));
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ["no likes", false, undefined],
    ["likes and dislikes", true, undefined],
    ["likes, dislikes and a mix", true, "92,10"],
  ])("agree for a reader with %s", async (_, rated, mix) => {
    const store = await open();
    if (rated) {
      for (const n of [4, 9, 23]) await store.saveFeedback(PERSONAL_OWNER, id(n), "thumbs_up");
      await store.saveFeedback(PERSONAL_OWNER, id(2), "thumbs_down");
    }
    if (mix) await store.saveMix(PERSONAL_OWNER, mix);
    const rows = await exploreRows(store, PAGE_SIZE);
    expect(rows).toHaveLength(PAGE_SIZE);
    for (const r of rows) expect([r.id, await paperScore(store, r.id)]).toEqual([r.id, r.score]);
    // the list is best first, and so are its scores
    expect(rows.map((r) => r.score)).toEqual(rows.map((r) => r.score).sort((a, b) => b - a));
    // a paper further down, on the page that "Show 20 more" reaches it with
    const longer = (await exploreRows(store, 3 * PAGE_SIZE)).slice(2 * PAGE_SIZE);
    expect(await paperScore(store, longer[5]!.id)).toBe(longer[5]!.score);
  });

  it("moves with a like, as the row does", async () => {
    const store = await open();
    // id(18) shares id(13)'s topic, so liking id(13) lifts it; id(13) itself stays (#136)
    const before = [await paperScore(store, id(13)), await paperScore(store, id(18))];
    await store.saveFeedback(PERSONAL_OWNER, id(13), "thumbs_up");
    const after = [await paperScore(store, id(13)), await paperScore(store, id(18))];
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toBeGreaterThan(before[1]!);
    expect(after[0]).toBe((await exploreRows(store, MAX_ROWS)).find((r) => r.id === id(13))!.score);
  });

  it("scores a paper past Explore's last row and a hidden one, and knows none for a paper that isn't there", async () => {
    const store = await open();
    const listed = new Set((await exploreRows(store, MAX_ROWS)).map((r) => r.id));
    const past = Array.from({ length: COUNT }, (_, n) => id(n)).find((i) => !listed.has(i))!;
    expect(await paperScore(store, past)).toBeTypeOf("number");
    const before = await paperScore(store, id(4));
    await store.hideItem(PERSONAL_OWNER, id(4));
    expect(await paperScore(store, id(4))).toBe(before);
    expect(await paperScore(store, "nope")).toBeUndefined();
  });

  it("reads only: the stored mix stays as it was", async () => {
    const store = await open();
    await store.saveMix(PERSONAL_OWNER, "92,10");
    await paperScore(store, id(4));
    expect(await store.getMix(PERSONAL_OWNER)).toBe("92,10");
  });
});

describe("a saved paper in Explore (#136)", () => {
  beforeEach(() => vi.stubEnv("RADAR_MODE", "personal"));
  afterEach(() => vi.unstubAllEnvs());

  it("gains nothing from its own save, and keeps its slot and score while Not for me shows Undo", async () => {
    const store = await open();
    const before = await paperScore(store, id(13));
    // id(13) and id(18) share a topic; saving both must lift neither
    await saveItem(store, PERSONAL_OWNER, id(18));
    await saveItem(store, PERSONAL_OWNER, id(13));
    const reader = await loadListReader(store, PERSONAL_OWNER, await loadReactions(store, PERSONAL_OWNER), undefined, now);
    const { boost } = exploreRanking(await store.listItems(), reader, MAX_ROWS);
    expect(boost?.get(id(13))).toBeUndefined();
    expect(boost?.get(id(18))).toBeUndefined();
    expect(await paperScore(store, id(13))).toBe(before);

    const rows = await exploreRows(store, MAX_ROWS);
    const slot = rows.findIndex((r) => r.id === id(13));
    await notForMe(store, PERSONAL_OWNER, id(13));
    const undo = await exploreRows(store, MAX_ROWS);
    expect(undo[slot]).toEqual({ ...rows[slot]!, undo: true });
    expect(undo.map((r) => r.id)).toEqual(rows.map((r) => r.id));
  });

  it("keeps a neighbour's slot and score while Undo shows on a dropped save", async () => {
    const store = await open();
    // id(13) and id(18) share a topic; dropping the save of id(13) keeps its thumbs-up, so it still lifts id(18)
    await saveItem(store, PERSONAL_OWNER, id(13));
    expect(await store.updateSaved(PERSONAL_OWNER, id(13), { status: "dropped" })).toBe(true);
    const rows = await exploreRows(store, MAX_ROWS);
    const slot = rows.findIndex((r) => r.id === id(18));
    await notForMe(store, PERSONAL_OWNER, id(13));
    const undo = await exploreRows(store, MAX_ROWS);
    expect(undo[slot]).toEqual(rows[slot]);
    expect(undo.map((r) => [r.id, r.score])).toEqual(rows.map((r) => [r.id, r.score]));
  });
});
