import { describe, expect, it, vi } from "vitest";
import { EMBED_CONFIG, SEARCH_CONFIG } from "@/config/industries";
import type { EmbeddingAdapter } from "@/judge/model";
import { queryCache, searchBy } from "./meaning-search";

const vectors = new Map([["p1", new Float32Array([1, 0])]]);
const store = { listVectors: vi.fn(async () => vectors) };
const embedder = (embedQuery: EmbeddingAdapter["embedQuery"], model = "m@2") => {
  const adapter: EmbeddingAdapter = { model, embedDocuments: async () => [], embedQuery: vi.fn(embedQuery) };
  return adapter;
};
const quiet = () => {};
/** A fresh cache for each search, so no test sees another's vectors. */
const deps = (more: Partial<Parameters<typeof searchBy>[4]> = {}) => ({ log: quiet, cache: queryCache(), ...more });

describe("searchBy", () => {
  it("searches by meaning with the query's vector and the configured gap and floor, in one call", async () => {
    const e = embedder(async () => [0, 1]);
    expect(await searchBy("privacy tools", e, store, ["p1", "p2"], deps())).toEqual({
      by: "meaning",
      meaning: { query: [0, 1], vectors, gap: SEARCH_CONFIG.gap, floor: SEARCH_CONFIG.floor },
    });
    expect(e.embedQuery).toHaveBeenCalledTimes(1);
    expect(e.embedQuery).toHaveBeenCalledWith("privacy tools");
    expect(store.listVectors).toHaveBeenCalledWith("m@2");
  });

  it.each([
    ["Gemini asks to slow down (a rate limit, not proof the day's quota is spent)", new Error("Gemini call failed (HTTP 429): Resource has been exhausted"), "limit"],
    ["the call fails", new Error("Gemini call failed (HTTP 500): internal"), "failed"],
  ])("falls back to words when %s, and logs why", async (_name, error, because) => {
    const lines: string[] = [];
    const e = embedder(async () => {
      throw error;
    });
    expect(await searchBy("agents", e, store, ["p1"], deps({ log: (l) => lines.push(l) }))).toEqual({ by: "words", because });
    expect(lines).toEqual([`Search by meaning fell back to words: ${error.message}`]);
  });

  it("says the search took too long when the call fails at the time limit", async () => {
    let t = 0;
    const e = embedder(async () => {
      t += EMBED_CONFIG.queryTimeoutMs;
      throw new Error("Gemini call failed: no full answer within 3000 ms");
    });
    expect(await searchBy("agents", e, store, ["p1"], deps({ now: () => t }))).toEqual({ by: "words", because: "slow" });
  });

  it("goes by words without a key", async () => {
    expect(await searchBy("agents", undefined, store, ["p1"], deps())).toEqual({ by: "words", because: "no-key" });
  });

  it("makes no call when none of the papers searched has a vector", async () => {
    const e = embedder(async () => [1, 0]);
    expect(await searchBy("agents", e, store, ["p2"], deps())).toEqual({ by: "words", because: "no-vectors" });
    expect(e.embedQuery).not.toHaveBeenCalled();
  });
});

describe("the query cache", () => {
  it("embeds the same search once, so Show more and a filter change make no new call", async () => {
    const cache = queryCache();
    const e = embedder(async () => [0, 1]);
    for (let n = 0; n < 3; n++) expect((await searchBy("detecting deepfakes", e, store, ["p1"], { log: quiet, cache })).by).toBe("meaning");
    expect(e.embedQuery).toHaveBeenCalledTimes(1);
  });

  it("trims the search first, so \"deepfakes\" and \"deepfakes \" are one search, embedded as typed without the spaces", async () => {
    const cache = queryCache();
    const e = embedder(async () => [0, 1]);
    await searchBy("deepfakes", e, store, ["p1"], { log: quiet, cache });
    await searchBy(" deepfakes ", e, store, ["p1"], { log: quiet, cache });
    expect(e.embedQuery).toHaveBeenCalledTimes(1);
    expect(e.embedQuery).toHaveBeenCalledWith("deepfakes");
  });

  it("keys by the exact text and the model label", async () => {
    const cache = queryCache();
    const a = embedder(async () => [0, 1]);
    const b = embedder(async () => [1, 0], "other@2");
    await searchBy("deepfakes", a, store, ["p1"], { log: quiet, cache });
    await searchBy("Deepfakes", a, store, ["p1"], { log: quiet, cache });
    await searchBy("deepfakes", b, store, ["p1"], { log: quiet, cache });
    expect(a.embedQuery).toHaveBeenCalledTimes(2);
    expect(b.embedQuery).toHaveBeenCalledTimes(1);
  });

  it("never keeps a failure: the next search tries again", async () => {
    const cache = queryCache();
    let fail = true;
    const e = embedder(async () => {
      if (fail) throw new Error("Gemini call failed (HTTP 500): internal");
      return [0, 1];
    });
    expect((await searchBy("agents", e, store, ["p1"], { log: quiet, cache })).by).toBe("words");
    fail = false;
    expect((await searchBy("agents", e, store, ["p1"], { log: quiet, cache })).by).toBe("meaning");
    expect(e.embedQuery).toHaveBeenCalledTimes(2);
  });

  it("forgets a search after its time limit", () => {
    let t = 0;
    const cache = queryCache({ ttlMs: 1000, now: () => t });
    cache.set("m@2", "agents", [1]);
    t = 999;
    expect(cache.get("m@2", "agents")).toEqual([1]);
    t = 1000;
    expect(cache.get("m@2", "agents")).toBeUndefined();
  });

  it("stays small: past its size, the oldest search goes first", () => {
    const cache = queryCache({ maxEntries: 2 });
    cache.set("m", "a", [1]);
    cache.set("m", "b", [2]);
    cache.set("m", "c", [3]);
    expect([cache.get("m", "a"), cache.get("m", "b"), cache.get("m", "c")]).toEqual([undefined, [2], [3]]);
  });
});
