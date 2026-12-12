import { describe, expect, it, vi } from "vitest";
import { createArxivClient, type ResponseCache } from "./client";
import { FEED } from "./fixture";
import { parseAtomFeed, pdfLink } from "./parse";

const ok = (body = FEED) => new Response(body, { status: 200 });

function setup(responses: Response[], extra: Parameters<typeof createArxivClient>[0] = {}) {
  let t = 0;
  const sleeps: number[] = [];
  const fetchMock = vi.fn(async () => responses.shift() ?? ok());
  const client = createArxivClient({
    fetch: fetchMock as unknown as typeof fetch,
    now: () => t,
    sleep: async (ms) => {
      sleeps.push(ms);
      t += ms;
    },
    ...extra,
  });
  return { client, fetchMock, sleeps };
}

describe("parseAtomFeed", () => {
  it("normalises entries", () => {
    const [first, second] = parseAtomFeed(FEED);
    expect(first).toEqual({
      id: "2412.00001",
      title: "Robots that learn <fast>",
      authors: ["Ada Lovelace", "Alan Turing"],
      abstract: "An abstract & more on two lines.",
      categories: ["cs.RO", "cs.SE"],
      publishedAt: "2026-12-04T09:00:00Z",
      updatedAt: "2026-12-05T10:00:00Z",
      absUrl: "https://arxiv.org/abs/2412.00001",
      pdfUrl: "http://arxiv.org/pdf/2412.00001v2",
    });
    expect(second?.id).toBe("2412.00002");
  });

  it("returns nothing for an empty feed", () => {
    expect(parseAtomFeed("<feed></feed>")).toEqual([]);
  });
});

describe("arXiv client", () => {
  it("sends a polite request for one category", async () => {
    const { client, fetchMock } = setup([ok()]);
    const papers = await client.fetchCategory("cs.RO", 5);
    expect(papers).toHaveLength(2);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("search_query=cat%3Acs.RO");
    expect(url).toContain("max_results=5");
    expect(JSON.stringify(init.headers)).toContain("radar-paper-import");
  });

  it("waits so requests are at least the minimum interval apart", async () => {
    const { client, sleeps } = setup([ok(), ok()], { minRequestIntervalMs: 3000 });
    await client.fetchCategory("cs.RO", 1);
    await client.fetchCategory("cs.AI", 1);
    expect(sleeps).toEqual([3000]);
  });

  it("backs off on 429 and 5xx, then succeeds", async () => {
    const { client, fetchMock, sleeps } = setup(
      [new Response("", { status: 429 }), new Response("", { status: 503 }), ok()],
      { minRequestIntervalMs: 0, backoffBaseMs: 1000 },
    );
    expect(await client.fetchCategory("cs.RO", 1)).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sleeps).toEqual([1000, 2000]);
  });

  it("honours Retry-After", async () => {
    const { client, sleeps } = setup(
      [new Response("", { status: 429, headers: { "retry-after": "7" } }), ok()],
      { minRequestIntervalMs: 0 },
    );
    await client.fetchCategory("cs.RO", 1);
    expect(sleeps).toEqual([7000]);
  });

  it("gives up after the retry cap and does not retry other 4xx", async () => {
    const down = setup([1, 2, 3].map(() => new Response("", { status: 500 })), {
      minRequestIntervalMs: 0,
      maxRetries: 2,
    });
    await expect(down.client.fetchCategory("cs.RO", 1)).rejects.toThrow("500");
    expect(down.fetchMock).toHaveBeenCalledTimes(3);

    const bad = setup([new Response("", { status: 400 })], { minRequestIntervalMs: 0 });
    await expect(bad.client.fetchCategory("cs.RO", 1)).rejects.toThrow("400");
    expect(bad.fetchMock).toHaveBeenCalledTimes(1);
  });

  it("serves repeat requests from the cache within the TTL", async () => {
    const store = new Map<string, { body: string; storedAt: number }>();
    const cache: ResponseCache = {
      get: async (k) => store.get(k),
      set: async (k, body, storedAt) => void store.set(k, { body, storedAt }),
    };
    const { client, fetchMock } = setup([ok()], { cache, minRequestIntervalMs: 0 });
    await client.fetchCategory("cs.RO", 1);
    await client.fetchCategory("cs.RO", 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("pdfLink", () => {
  it("uses arXiv's PDF link over https, or builds one from the id", () => {
    expect(pdfLink({ id: "2412.01234", pdfUrl: "http://arxiv.org/pdf/2412.01234v2" })).toBe("https://arxiv.org/pdf/2412.01234v2");
    expect(pdfLink({ id: "cs/0501001", pdfUrl: null })).toBe("https://arxiv.org/pdf/cs/0501001");
  });
});
