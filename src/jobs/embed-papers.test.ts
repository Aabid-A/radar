import { describe, expect, it } from "vitest";
import { embeddingAdapter, type EmbedDocument, type EmbeddingAdapter } from "@/judge/model";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import type { Paper } from "@/sources/arxiv/types";
import { FAILURES_IN_A_ROW } from "./judge-papers";
import { embedNewPapers, NO_EMBEDDING_KEY } from "./embed-papers";

const scores = { opportunity: 4, opportunityReason: "r", commercial: 3, commercialReason: "r", difficulty: 2, difficultyReason: "r", barriers: 1, barriersReason: "r" , scale: 5 as const};
const paper = (id: string, day: number): Paper => ({
  id, title: `Paper ${id}`, authors: ["A"], abstract: `About ${id}`, categories: ["cs.CR"],
  publishedAt: `2026-12-${String(day).padStart(2, "0")}T10:00:00Z`, updatedAt: "2026-12-01T10:00:00Z", absUrl: `https://arxiv.org/abs/${id}`, pdfUrl: null,
});
// What the Gemini adapter throws once its retries are spent.
const quota = new Error("Gemini call failed (HTTP 429): Resource has been exhausted");

/** A stand-in embedder: answers `ok` calls with a vector per paper, then fails with `then`. Records what it was sent. */
function embedder(model: string, ok = Infinity, then: Error = quota) {
  const sent: EmbedDocument[][] = [];
  const adapter: EmbeddingAdapter = {
    model,
    async embedDocuments(docs) {
      if (sent.length >= ok) throw then;
      sent.push(docs);
      return docs.map((_, k) => [1, k, 0]);
    },
    embedQuery: async () => [1, 0, 0],
  };
  return { adapter, sent };
}

/** `judged` papers with scores plus `unjudged` without. */
async function storeWith(judged: number, unjudged = 0) {
  const store = createStore(openSqlite(":memory:"));
  await store.migrate();
  const papers = Array.from({ length: judged + unjudged }, (_, k) => paper(`p${k}`, k + 1));
  await store.savePapers(papers);
  for (const p of papers.slice(0, judged)) await store.saveScores(p.id, scores);
  return store;
}

describe("embedding judged papers", () => {
  it("gives every judged paper a vector from its title and abstract, and leaves unjudged ones alone", async () => {
    const store = await storeWith(3, 2);
    const { adapter, sent } = embedder("m@3");
    expect(await embedNewPapers({ embedder: adapter, store, batchSize: 2 })).toEqual({ embedded: 3, failed: 0, waiting: 0, quotaReached: false });
    expect(sent.map((b) => b.length)).toEqual([2, 1]);
    expect(sent.flat()).toContainEqual({ title: "Paper p0", text: "About p0" });
    const vectors = await store.listVectors("m@3");
    expect([...vectors.keys()].sort()).toEqual(["p0", "p1", "p2"]);
    expect([...vectors.get("p0")!]).toEqual([1, expect.any(Number), 0]);
  });

  it("only embeds papers judged since the last run", async () => {
    const store = await storeWith(2, 1);
    await embedNewPapers({ embedder: embedder("m@3").adapter, store });
    await store.saveScores("p2", scores);
    const { adapter, sent } = embedder("m@3");
    expect(await embedNewPapers({ embedder: adapter, store })).toMatchObject({ embedded: 1, waiting: 0 });
    expect(sent.flat().map((d) => d.title)).toEqual(["Paper p2"]);
  });

  it("stops cleanly when the quota runs out part-way, keeping what it made", async () => {
    const store = await storeWith(5);
    const lines: string[] = [];
    const r = await embedNewPapers({ embedder: embedder("m@3", 1).adapter, store, batchSize: 2, log: (l) => lines.push(l) });
    expect(r).toEqual({ embedded: 2, failed: 0, waiting: 3, quotaReached: true });
    expect((await store.listVectors("m@3")).size).toBe(2);
    expect(lines.join("\n")).toContain("quota reached after 2 of 5 papers");
    // The next run picks up the rest.
    expect(await embedNewPapers({ embedder: embedder("m@3").adapter, store, batchSize: 2 })).toMatchObject({ embedded: 3, waiting: 0 });
  });

  it("counts papers beyond the run's cap as waiting", async () => {
    const store = await storeWith(5);
    expect(await embedNewPapers({ embedder: embedder("m@3").adapter, store, limit: 3 })).toMatchObject({ embedded: 3, waiting: 2 });
  });

  it("gives every paper a new vector when the model changes, and never mixes the two", async () => {
    const store = await storeWith(3);
    await embedNewPapers({ embedder: embedder("old@3").adapter, store });
    expect(await store.countPapersToEmbed("new@3")).toBe(3);
    const r = await embedNewPapers({ embedder: embedder("new@3", 1).adapter, store, batchSize: 2 });
    expect(r).toMatchObject({ embedded: 2, waiting: 1, quotaReached: true });
    // Half-way through the change, each model sees only its own vectors.
    expect([...(await store.listVectors("new@3")).keys()].sort()).toEqual(["p1", "p2"]);
    expect([...(await store.listVectors("old@3")).keys()]).toEqual(["p0"]);
  });

  it("tries a failed batch again in parts, so only the paper Gemini refuses is left out", async () => {
    const store = await storeWith(5);
    const sent: string[][] = [];
    const picky: EmbeddingAdapter = {
      model: "m@3",
      async embedDocuments(docs) {
        sent.push(docs.map((d) => d.title));
        if (docs.some((d) => d.title === "Paper p1")) throw new Error("Gemini call failed (HTTP 400): invalid content");
        return docs.map(() => [1, 0, 0]);
      },
      embedQuery: async () => [1, 0, 0],
    };
    const lines: string[] = [];
    expect(await embedNewPapers({ embedder: picky, store, batchSize: 3, log: (l) => lines.push(l) })).toEqual({ embedded: 4, failed: 1, waiting: 1, quotaReached: false });
    // newest first: the second batch holds the refused paper, and is tried again in halves
    expect(sent).toEqual([["Paper p4", "Paper p3", "Paper p2"], ["Paper p1", "Paper p0"], ["Paper p1"], ["Paper p0"]]);
    expect([...(await store.listVectors("m@3")).keys()].sort()).toEqual(["p0", "p2", "p3", "p4"]);
    expect(lines[0]).toBe("skipped paper p1: Gemini call failed (HTTP 400): invalid content");
    // the refused paper is tried again next run
    expect(await embedNewPapers({ embedder: picky, store })).toMatchObject({ embedded: 0, failed: 1, waiting: 1 });
  });

  it("splits a refused batch in halves, so finding the one bad paper takes a few calls, not one per paper", async () => {
    const store = await storeWith(8);
    const sizes: number[] = [];
    const picky: EmbeddingAdapter = {
      model: "m@3",
      async embedDocuments(docs) {
        sizes.push(docs.length);
        if (docs.some((d) => d.title === "Paper p0")) throw new Error("Gemini call failed (HTTP 400): invalid content");
        return docs.map(() => [1, 0, 0]);
      },
      embedQuery: async () => [1, 0, 0],
    };
    expect(await embedNewPapers({ embedder: picky, store, batchSize: 8 })).toEqual({ embedded: 7, failed: 1, waiting: 1, quotaReached: false });
    // newest first, so p0 is last: 8, then the good half and the half with p0, and so on down to p0 alone
    expect(sizes).toEqual([8, 4, 4, 2, 2, 1, 1]);
  });

  it("stops at the quota even while trying the halves of a refused batch", async () => {
    const store = await storeWith(3);
    let calls = 0;
    const adapter: EmbeddingAdapter = {
      model: "m@3",
      async embedDocuments(docs) {
        calls++;
        if (calls === 1) throw new Error("Gemini returned 1 vectors for 3 texts");
        if (calls === 3) throw quota;
        return docs.map(() => [1, 0, 0]);
      },
      embedQuery: async () => [1, 0, 0],
    };
    // the refused 3 split into 2 (embedded) and 1 (stopped by the quota)
    expect(await embedNewPapers({ embedder: adapter, store, batchSize: 3 })).toEqual({ embedded: 2, failed: 0, waiting: 1, quotaReached: true });
  });

  it("fails the step when batches fail in a row", async () => {
    const store = await storeWith(FAILURES_IN_A_ROW + 1);
    const broken = embedder("m@3", 0, new Error("Gemini call failed (HTTP 400): bad request")).adapter;
    await expect(embedNewPapers({ embedder: broken, store, batchSize: 1 })).rejects.toThrow("HTTP 400");
  });

  it("skips with a clear line when there is no embedder", async () => {
    const store = await storeWith(2);
    const lines: string[] = [];
    expect(await embedNewPapers({ embedder: undefined, store, log: (l) => lines.push(l) })).toEqual({ embedded: 0, failed: 0, waiting: 0, quotaReached: false, skipped: NO_EMBEDDING_KEY });
    expect(lines).toEqual([`No meaning vectors made: ${NO_EMBEDDING_KEY}`]);
  });
});

describe("the embedder with the Claude provider", () => {
  it("is Gemini's when a Gemini key is set", () => {
    expect(embeddingAdapter({ RADAR_MODEL_PROVIDER: "claude", GEMINI_API_KEY: "test-key" })?.model).toBe("gemini-embedding-2@768");
  });

  it("is missing without a Gemini key, so the step skips", () => {
    expect(embeddingAdapter({ RADAR_MODEL_PROVIDER: "claude", ANTHROPIC_API_KEY: "test-key" })).toBeUndefined();
  });
});
