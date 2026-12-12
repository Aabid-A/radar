import { describe, expect, it } from "vitest";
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
});
