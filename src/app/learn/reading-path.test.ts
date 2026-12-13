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
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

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

  it.each([
    ["gemini", "limits requests", async () => Response.json({ error: {} }, { status: 429 })],
    ["gemini", "never answers", () => new Promise<Response>(() => {})],
    ["claude", "limits requests", async () => Response.json({ error: {} }, { status: 429 })],
    ["claude", "never answers", () => new Promise<Response>(() => {})],
  ])("says so within 20 seconds and stores nothing when %s %s", async (provider, _name, model) => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubEnv("RADAR_MODEL_PROVIDER", provider);
    vi.stubEnv("GEMINI_API_KEY", "test");
    vi.stubEnv("ANTHROPIC_API_KEY", "test");
    const work = { id: "https://openalex.org/W1", title: "Basics", publication_year: 2019, cited_by_count: 1, abstract_inverted_index: { An: [0] } };
    vi.stubGlobal("fetch", vi.fn(async (url: unknown) => (String(url).startsWith("https://api.openalex.org/") ? Response.json({ results: [work] }) : model())));
    const store = await fresh();
    await store.saveEnrichment("p1", { citations: { citationCount: 1, cited: ["W1"], citing: [] }, repos: [] });

    let loaded: unknown = "still waiting";
    void loadReadingPath(store, "p1").then((l) => (loaded = l));
    await vi.advanceTimersByTimeAsync(20_000);

    expect(loaded).toEqual({ message: "The reading path isn't available right now. Try again later." });
    expect(await store.getReadingPath("p1")).toBeUndefined();
  });
});
