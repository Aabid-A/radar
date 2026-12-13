import { describe, expect, it, vi } from "vitest";
import { SEARCH_CONFIG } from "@/config/industries";
import type { EmbeddingAdapter } from "@/judge/model";
import { searchBy } from "./meaning-search";

const vectors = new Map([["p1", new Float32Array([1, 0])]]);
const store = { listVectors: vi.fn(async () => vectors) };
const embedder = (embedQuery: EmbeddingAdapter["embedQuery"]) => {
  const adapter: EmbeddingAdapter = { model: "m@2", embedDocuments: async () => [], embedQuery: vi.fn(embedQuery) };
  return adapter;
};
const quiet = () => {};

describe("searchBy", () => {
  it("searches by meaning with the query's vector and the configured gap and floor, in one call", async () => {
    const e = embedder(async () => [0, 1]);
    expect(await searchBy("privacy tools", e, store, ["p1", "p2"], quiet)).toEqual({
      by: "meaning",
      meaning: { query: [0, 1], vectors, gap: SEARCH_CONFIG.gap, floor: SEARCH_CONFIG.floor },
    });
    expect(e.embedQuery).toHaveBeenCalledTimes(1);
    expect(e.embedQuery).toHaveBeenCalledWith("privacy tools");
    expect(store.listVectors).toHaveBeenCalledWith("m@2");
  });

  it.each([
    ["the quota is spent", new Error("Gemini call failed (HTTP 429): Resource has been exhausted"), "quota"],
    ["the call fails", new Error("Gemini call failed (HTTP 500): internal"), "failed"],
    ["the call takes too long", new Error("Gemini call failed: no full answer within 3000 ms"), "failed"],
  ])("falls back to words when %s, and logs why", async (_name, error, because) => {
    const lines: string[] = [];
    const e = embedder(async () => {
      throw error;
    });
    expect(await searchBy("agents", e, store, ["p1"], (l) => lines.push(l))).toEqual({ by: "words", because });
    expect(lines).toEqual([`Search by meaning fell back to words: ${error.message}`]);
  });

  it("goes by words without a key", async () => {
    expect(await searchBy("agents", undefined, store, ["p1"], quiet)).toEqual({ by: "words", because: "no-key" });
  });

  it("makes no call when none of the papers searched has a vector", async () => {
    const e = embedder(async () => [1, 0]);
    expect(await searchBy("agents", e, store, ["p2"], quiet)).toEqual({ by: "words", because: "no-vectors" });
    expect(e.embedQuery).not.toHaveBeenCalled();
  });
});
