import { describe, expect, it } from "vitest";
import { createArxivClient } from "@/sources/arxiv/client";
import { FEED } from "@/sources/arxiv/fixture";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import { importArxiv } from "./import-arxiv";

function setup() {
  // Every category returns the same two papers: each paper is "listed in several categories".
  const client = createArxivClient({
    fetch: (async () => new Response(FEED)) as unknown as typeof fetch,
    sleep: async () => {},
    minRequestIntervalMs: 0,
  });
  return { client, store: createStore(openSqlite(":memory:")) };
}

describe("importArxiv", () => {
  it("stores each paper once, even when listed in several categories", async () => {
    const { client, store } = setup();
    const lines: string[] = [];
    const summary = await importArxiv({ client, store, log: (l) => lines.push(l) }, ["dev-tools"]);
    expect(summary).toEqual({ fetched: 4, added: 2, skipped: 2 });
    expect(await store.listPapers()).toHaveLength(2);
    expect(lines.at(-1)).toBe("4 fetched, 2 new, 2 skipped as duplicates");
  });

  it("re-running the import creates no duplicates", async () => {
    const { client, store } = setup();
    await importArxiv({ client, store }, ["dev-tools"]);
    const second = await importArxiv({ client, store }, ["dev-tools"]);
    expect(second.added).toBe(0);
    expect(await store.listPapers()).toHaveLength(2);
  });

  it("round-trips a paper through the store", async () => {
    const { client, store } = setup();
    await importArxiv({ client, store }, ["dev-tools"]);
    const [p] = await store.listPapers();
    expect(p?.authors).toEqual(["Ada Lovelace", "Alan Turing"]);
    expect(p?.categories).toContain("cs.RO");
  });
});
