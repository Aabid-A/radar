import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

let path = "/";
vi.mock("next/navigation", () => ({ usePathname: () => path }));
const { HeaderSearch } = await import("./HeaderSearch");

const box = (at: string, explore: boolean) => {
  path = at;
  return renderToStaticMarkup(createElement(HeaderSearch, { placeholder: "Search papers", explore }));
};

describe("the header's search box", () => {
  it("is left out on Explore, which has its own search box", () => {
    expect(box("/explore", true)).toBe("");
  });

  it("is there on every other page", () => {
    for (const at of ["/", "/feedback", "/paper/2612.1", "/explorer"]) expect(box(at, true)).toContain('name="q"');
    expect(box("/briefing/security", false)).toContain('action="/search"');
  });
});
