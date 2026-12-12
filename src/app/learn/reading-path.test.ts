import { afterEach, describe, expect, it, vi } from "vitest";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import { loadReadingPath } from "./reading-path";

const paper = { id: "p1", title: "T", authors: [], abstract: "", categories: ["cs.CR"], publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: "u", pdfUrl: null };

async function fresh() {
  const store = createStore(openSqlite(":memory:"));
  await store.migrate();
  await store.savePapers([paper]);
  return store;
}

describe("loadReadingPath", () => {
  it("serves a built path from the store", async () => {
    const store = await fresh();
    const path = [{ paperId: "W1", title: "Basics", year: 2019, summary: "s", questions: [{ question: "q", answer: "a" }] }];
    await store.saveReadingPath("p1", path);
    expect(await loadReadingPath(store, "p1")).toEqual({ path });
  });

  it("says why there is no path for a paper without citations", async () => {
    const store = await fresh();
    const loaded = await loadReadingPath(store, "p1");
    expect(loaded).toEqual({ message: expect.stringContaining("citations") });
  });

  describe("when OpenAlex can't answer", () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    const neverAnswers = (_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)));

    it.each([
      ["limits requests", async () => new Response("", { status: 429, headers: { "retry-after": "765" } })],
      ["keeps failing", async () => new Response("", { status: 503 })],
      ["can't be reached", async () => Promise.reject(new TypeError("fetch failed"))],
      ["never answers", neverAnswers],
    ])("says so within 10 seconds and stores nothing when it %s", async (_name, openAlex) => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.stubGlobal("fetch", vi.fn(openAlex));
      const store = await fresh();
      await store.saveEnrichment("p1", { citations: { citationCount: 1, cited: ["W1"], citing: [] }, repos: [] });

      let loaded: unknown = "still waiting";
      void loadReadingPath(store, "p1").then((l) => (loaded = l));
      await vi.advanceTimersByTimeAsync(10_000);

      expect(loaded).toEqual({ message: "The reading path isn't available right now. Try again later." });
      expect(await store.getReadingPath("p1")).toBeUndefined();
    });
  });
});
