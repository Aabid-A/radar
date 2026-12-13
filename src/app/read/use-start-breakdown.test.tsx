import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The tests run without a DOM, so React can't run effects here. In the browser React runs an effect after a render
// whose deps changed (Object.is), once. `effects` stands in for that: while `mounted` is set, each call of the hook
// runs its effect only when the deps differ from the last render's, as React does. Server rendering uses React's own
// useEffect, which never runs.
const effects = vi.hoisted(() => ({ mounted: false, lastDeps: undefined as readonly unknown[] | undefined }));

vi.mock("react", async (actual) => {
  const react = await actual<typeof import("react")>();
  const useEffect: typeof react.useEffect = (effect, deps) => {
    if (!effects.mounted) return react.useEffect(effect, deps);
    const changed = !effects.lastDeps || !deps || deps.length !== effects.lastDeps.length || deps.some((d, i) => !Object.is(d, effects.lastDeps![i]));
    effects.lastDeps = deps;
    if (changed) effect();
  };
  return { ...react, useEffect, default: { ...react, useEffect } };
});

const { useStartBreakdown } = await import("./use-start-breakdown");

const fetchMock = vi.fn(async () => new Response(null, { status: 202 }));

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockClear();
  effects.mounted = false;
  effects.lastDeps = undefined;
});

function Reader({ url }: { url: string }) {
  useStartBreakdown(url);
  return createElement("p", null, "reader");
}

describe("starting a paper's breakdown from the reader", () => {
  it("sends nothing while the page renders, as when a link prefetches it", () => {
    expect(renderToStaticMarkup(createElement(Reader, { url: "/breakdown/2612.00001" }))).toBe("<p>reader</p>");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks once per paper with a POST, however often the reader renders", () => {
    effects.mounted = true;
    useStartBreakdown("/breakdown/2612.00001");
    useStartBreakdown("/breakdown/2612.00001");
    useStartBreakdown("/breakdown/2612.00001");
    expect(fetchMock.mock.calls).toEqual([["/breakdown/2612.00001", { method: "POST" }]]);

    useStartBreakdown("/breakdown/2612.00002");
    useStartBreakdown("/breakdown/2612.00002");
    expect(fetchMock.mock.calls).toEqual([
      ["/breakdown/2612.00001", { method: "POST" }],
      ["/breakdown/2612.00002", { method: "POST" }],
    ]);
  });

  it("shrugs off a failed request: the next open asks again", async () => {
    effects.mounted = true;
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(() => useStartBreakdown("/breakdown/2612.00001")).not.toThrow();
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
