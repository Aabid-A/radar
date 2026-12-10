import { describe, expect, it, vi } from "vitest";
import { createArxivClient } from "@/sources/arxiv/client";
import { FEED } from "@/sources/arxiv/fixture";
import { createGithubClient, findRepos } from "@/sources/github/client";
import { createOpenAlexClient } from "@/sources/openalex/client";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import { enrichPapers } from "./enrich-papers";
import { importArxiv } from "./import-arxiv";

const json = (v: unknown) => new Response(JSON.stringify(v));
const noWait = { sleep: async () => {}, minRequestIntervalMs: 0 };

// Recorded-shape responses. The fixture feed holds 2000.00001-style ids; see arxiv/fixture.ts.
function openAlexFetch(known: Set<string>) {
  return vi.fn(async (url: string | URL | Request) => {
    const u = decodeURIComponent(String(url));
    if (u.includes("/works?")) return json({ results: [{ id: "https://openalex.org/W9" }] });
    const id = [...known].find((k) => u.includes(`arXiv.${k}?`));
    if (!id) return new Response("{}", { status: 404 });
    return json({ id: "https://openalex.org/W1", cited_by_count: 42, referenced_works: ["https://openalex.org/W2"] });
  });
}

const githubFetch = vi.fn(async (url: string | URL | Request, _init?: RequestInit) =>
  String(url).endsWith("/repos/ada/robots")
    ? json({ full_name: "ada/robots", stargazers_count: 120, pushed_at: "2025-01-02T03:04:05Z" })
    : new Response("{}", { status: 404 }),
);

async function setup(known: Set<string>) {
  const store = createStore(openSqlite(":memory:"));
  const arxiv = createArxivClient({ fetch: (async () => new Response(FEED)) as unknown as typeof fetch, ...noWait });
  await importArxiv({ client: arxiv, store }, ["security"]);
  const [first] = await store.listPapers();
  const ids = (await store.listPapers()).map((p) => p.id);
  return { store, ids, first, known };
}

describe("findRepos", () => {
  it("finds unique repositories in text", () => {
    expect(findRepos("Code: https://github.com/ada/robots. Also github.com/ada/Robots.git and github.com/x/y, see")).toEqual([
      "ada/robots",
      "x/y",
    ]);
    expect(findRepos("no links")).toEqual([]);
  });
});

describe("enrichPapers", () => {
  it("stores citations and linked repos, and retries papers the source did not know", async () => {
    const { store, ids } = await setup(new Set());
    const [knownId, unknownId] = ids as [string, string];
    // Put a repo link into one abstract by storing a paper that mentions it.
    await store.savePapers([
      { id: "9999.00001", title: "T", authors: [], abstract: "Code at https://github.com/ada/robots and https://github.com/gone/away", categories: ["cs.CR"], publishedAt: "2030-01-01", updatedAt: "2030-01-01", absUrl: "u", pdfUrl: null },
    ]);
    const known = new Set([knownId, "9999.00001"]);
    const oa = openAlexFetch(known);
    const deps = {
      openAlex: createOpenAlexClient({ fetch: oa as unknown as typeof fetch, ...noWait }),
      github: createGithubClient({ fetch: githubFetch as unknown as typeof fetch, ...noWait, token: "secret-token" }),
      store,
    };

    expect(await enrichPapers(deps)).toEqual({ enriched: 2, notFound: 1, retried: 0 });
    const e = await store.getEnrichment("9999.00001");
    expect(e?.status).toBe("enriched");
    expect(e?.citations).toEqual({ citationCount: 42, cited: ["W2"], citing: ["W9"] });
    expect(e?.repos).toEqual([{ fullName: "ada/robots", stars: 120, pushedAt: "2025-01-02T03:04:05Z" }]);
    expect(githubFetch.mock.calls[0]?.[1]).toMatchObject({ headers: { Authorization: "Bearer secret-token" } });

    // The unknown paper is kept, marked not enriched, and tried again; the enriched ones are left alone.
    expect((await store.getEnrichment(unknownId))).toMatchObject({ status: "not_enriched", citations: null, attempts: 1 });
    expect((await store.listPapers()).length).toBe(3);
    expect(await enrichPapers(deps)).toEqual({ enriched: 0, notFound: 1, retried: 1 });
    expect((await store.getEnrichment(unknownId))?.attempts).toBe(2);

    // Once the source learns the paper, a later run enriches it.
    known.add(unknownId);
    expect(await enrichPapers(deps)).toEqual({ enriched: 1, notFound: 0, retried: 1 });
    expect((await store.getEnrichment(unknownId))?.status).toBe("enriched");
    expect(await enrichPapers(deps)).toEqual({ enriched: 0, notFound: 0, retried: 0 });
  });

  it("leaves papers outside today's industries alone", async () => {
    const { store } = await setup(new Set());
    await store.savePapers([
      { id: "old.robotics", title: "R", authors: [], abstract: "", categories: ["cs.RO"], publishedAt: "2030-01-01", updatedAt: "2030-01-01", absUrl: "u", pdfUrl: null },
    ]);
    const oa = openAlexFetch(new Set());
    const summary = await enrichPapers({
      openAlex: createOpenAlexClient({ fetch: oa as unknown as typeof fetch, ...noWait }),
      github: createGithubClient({ fetch: githubFetch as unknown as typeof fetch, ...noWait }),
      store,
    });
    expect(summary.notFound).toBe(2);
    expect(await store.getEnrichment("old.robotics")).toBeUndefined();
  });

  it("respects the per-run limit", async () => {
    const { store } = await setup(new Set());
    const oa = openAlexFetch(new Set());
    const summary = await enrichPapers({
      openAlex: createOpenAlexClient({ fetch: oa as unknown as typeof fetch, ...noWait }),
      github: createGithubClient({ fetch: githubFetch as unknown as typeof fetch, ...noWait }),
      store,
      limit: 1,
    });
    expect(summary.notFound).toBe(1);
  });
});

describe("source politeness", () => {
  it("backs off on 429 and sends a User-Agent without personal details", async () => {
    const sleeps: number[] = [];
    const f = vi.fn()
      .mockResolvedValueOnce(new Response("", { status: 429, headers: { "retry-after": "2" } }))
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(json({ id: "https://openalex.org/W1", cited_by_count: 1 }));
    f.mockResolvedValue(json({ results: [] }));
    const client = createOpenAlexClient({ fetch: f as unknown as typeof fetch, sleep: async (ms) => void sleeps.push(ms), minRequestIntervalMs: 0, backoffBaseMs: 100 });
    await client.fetchCitations("2412.00001");
    expect(sleeps.filter((s) => s >= 100)).toEqual([2000, 200]);
    expect((f.mock.calls[0]![1] as RequestInit).headers).toMatchObject({ "User-Agent": "radar-paper-enrichment/0.1" });
  });

  it("serves repeated requests from the cache", async () => {
    const store = new Map<string, { body: string; storedAt: number }>();
    const cache = { get: async (k: string) => store.get(k), set: async (k: string, body: string, storedAt: number) => void store.set(k, { body, storedAt }) };
    const f = vi.fn(async () => json({ full_name: "a/b", stargazers_count: 1, pushed_at: "x" }));
    const client = createGithubClient({ fetch: f as unknown as typeof fetch, cache, ...noWait });
    await client.fetchRepo("a/b");
    await client.fetchRepo("a/b");
    expect(f).toHaveBeenCalledTimes(1);
  });
});
