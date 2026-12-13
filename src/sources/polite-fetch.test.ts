import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPoliteByteFetcher, createPoliteFetcher } from "./polite-fetch";

const LIMIT = 10_000;

/** A server that accepts the request and never answers; like the real fetch, it ends when the signal aborts. */
const neverAnswers = (_url: unknown, init?: RequestInit) =>
  new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)));

/** Sends the headers, then never finishes the body. */
const stallsInBody = async (_url: unknown, init?: RequestInit) =>
  new Response(new ReadableStream({ start: (c) => init?.signal?.addEventListener("abort", () => c.error(init.signal!.reason)) }));

const status = (code: number, headers?: Record<string, string>) => new Response("", { status: code, headers });

function fetcher(fetch: unknown, maxTotalMs?: number) {
  return createPoliteFetcher({
    fetch: fetch as typeof globalThis.fetch,
    minRequestIntervalMs: 0,
    maxRetries: 4,
    backoffBaseMs: 5000,
    cacheTtlMs: 0,
    userAgent: "test/0.1",
    makeError: (m) => new Error(m),
    maxTotalMs,
  });
}

/** How the request ended, and after how long on the fake clock. Still open after an hour counts as never. */
async function outcome(request: Promise<string | undefined>) {
  const start = Date.now();
  let ended: { result: string | undefined; afterMs: number } | undefined;
  const end = (result: string | undefined) => void (ended = { result, afterMs: Date.now() - start });
  void request.then(end, (e: Error) => end(e.message));
  await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
  return ended ?? "still open";
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("a polite fetcher with a time limit", () => {
  it("gives up at once when Retry-After is longer than the time left", async () => {
    const f = vi.fn(async () => status(429, { "retry-after": "765" }));
    expect(await outcome(fetcher(f, LIMIT)("u"))).toEqual({ result: "request failed with status 429", afterMs: 0 });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("still retries after a wait that fits", async () => {
    const f = vi.fn().mockResolvedValueOnce(status(429, { "retry-after": "2" })).mockResolvedValueOnce(new Response("ok"));
    expect(await outcome(fetcher(f, LIMIT)("u"))).toEqual({ result: "ok", afterMs: 2000 });
  });

  it("counts every wait towards the limit when the server keeps failing", async () => {
    const f = vi.fn(async () => status(503));
    // 5 s fits; the next back-off of 10 s doesn't
    expect(await outcome(fetcher(f, LIMIT)("u"))).toEqual({ result: "request failed with status 503", afterMs: 5000 });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it.each([["never answers", neverAnswers], ["stalls in the body", stallsInBody]])("ends a request that %s", async (_name, f) => {
    expect(await outcome(fetcher(f, LIMIT)("u"))).toEqual({ result: "request got no full answer within 10000 ms", afterMs: LIMIT });
  });

  it("ends a retry that never answers at the same limit, not a fresh one", async () => {
    const f = vi.fn(neverAnswers).mockResolvedValueOnce(status(429, { "retry-after": "4" }));
    expect(await outcome(fetcher(f, LIMIT)("u"))).toMatchObject({ afterMs: LIMIT });
  });

  it("leaves no timer running after an answer", async () => {
    expect(await fetcher(async () => new Response("ok"), LIMIT)("u")).toBe("ok");
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("a polite fetcher without a time limit", () => {
  it("waits as long as Retry-After says, up to maxRetries times", async () => {
    const f = vi.fn(async () => status(429, { "retry-after": "765" }));
    expect(await outcome(fetcher(f)("u"))).toEqual({ result: "request failed with status 429", afterMs: 4 * 765_000 });
    expect(f).toHaveBeenCalledTimes(5);
  });
});

describe("a polite byte fetcher", () => {
  const bytes = (fetch: unknown) =>
    createPoliteByteFetcher({
      fetch: fetch as typeof globalThis.fetch,
      minRequestIntervalMs: 0,
      maxRetries: 0,
      backoffBaseMs: 0,
      userAgent: "test/0.1",
      makeError: (m) => new Error(m),
      maxBytes: 4,
    })("u");

  it("returns the body as bytes", async () => {
    expect(await bytes(async () => new Response(new Uint8Array([1, 2, 3])))).toEqual(new Uint8Array([1, 2, 3]));
  });

  it("answers undefined on a 404", async () => {
    expect(await bytes(async () => status(404))).toBeUndefined();
  });

  it("refuses a body over the limit, by its length header or its size", async () => {
    await expect(bytes(async () => new Response("", { headers: { "content-length": "5" } }))).rejects.toThrow("larger than 4 bytes");
    await expect(bytes(async () => new Response(new Uint8Array(5)))).rejects.toThrow("larger than 4 bytes");
  });
});
