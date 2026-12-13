import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The tests run without a DOM, so React can't run effects or keep state here. While `mounted` is set, useEffect runs
// its effect on the first call and useState hands back a setter that does nothing, which is all this hook needs to
// show what it asks. Server rendering uses React's own hooks, whose effects never run.
const effects = vi.hoisted(() => ({ mounted: false, ran: false }));

vi.mock("react", async (actual) => {
  const react = await actual<typeof import("react")>();
  const useEffect: typeof react.useEffect = (effect, deps) => {
    if (!effects.mounted) return react.useEffect(effect, deps);
    if (!effects.ran) {
      effects.ran = true;
      effect();
    }
  };
  const useState = ((init: unknown) => (effects.mounted ? [init, () => {}] : react.useState(init))) as typeof react.useState;
  return { ...react, useEffect, useState, default: { ...react, useEffect, useState } };
});

const { useBreakdown } = await import("./use-breakdown");
const { ASK_AGAIN_MS } = await import("./learn");

const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ status: "making" }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("document", { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {} });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockClear();
  effects.mounted = false;
  effects.ran = false;
});

function Reader({ url }: { url: string }) {
  useBreakdown(url);
  return createElement("p", null, "reader");
}

const methods = () => fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? "GET"} ${url}`);

describe("the Learn panel's breakdown", () => {
  it("sends nothing while the page renders, as when a link prefetches it", () => {
    expect(renderToStaticMarkup(createElement(Reader, { url: "/breakdown/2612.00001" }))).toBe("<p>reader</p>");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("starts the breakdown with a POST once the reader is open, then only asks how it stands", async () => {
    effects.mounted = true;
    useBreakdown("/breakdown/2612.00001");
    await vi.advanceTimersByTimeAsync(0);
    expect(methods()).toEqual(["POST /breakdown/2612.00001"]);

    await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS * 2);
    expect(methods()).toEqual(["POST /breakdown/2612.00001", "GET /breakdown/2612.00001", "GET /breakdown/2612.00001"]);
  });

  it("stops asking once the breakdown is ready", async () => {
    effects.mounted = true;
    fetchMock.mockResolvedValueOnce(Response.json({ status: "ready", breakdown: { steps: [], keyTerms: [] } }));
    useBreakdown("/breakdown/2612.00001");
    await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS * 3);
    expect(methods()).toEqual(["POST /breakdown/2612.00001"]);
  });

  it("sends the POST again when Radar couldn't be reached the first time", async () => {
    effects.mounted = true;
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    useBreakdown("/breakdown/2612.00001");
    await vi.advanceTimersByTimeAsync(ASK_AGAIN_MS);
    expect(methods()).toEqual(["POST /breakdown/2612.00001", "POST /breakdown/2612.00001"]);
  });
});
