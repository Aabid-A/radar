import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "./proxy";

const call = (path: string, method = "GET") => proxy(new NextRequest(new URL(path, "http://localhost:3000"), { method }));

afterEach(() => vi.unstubAllEnvs());

describe("proxy", () => {
  it("redirects old pages on a laptop Radar, temporarily", () => {
    vi.stubEnv("RADAR_MODE", "personal");
    const res = call("/learn/cs%2F0501001");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("http://localhost:3000/paper/cs/0501001");
    expect(call("/search?q=passkeys").headers.get("location")).toBe("http://localhost:3000/explore?q=passkeys&since=any");
  });

  it("lets unknown pages and form posts through", () => {
    vi.stubEnv("RADAR_MODE", "personal");
    expect(call("/briefing/cooking").headers.get("location")).toBeNull();
    expect(call("/briefing/fintech", "POST").headers.get("location")).toBeNull();
  });

  it("leaves the hosted site's pages alone", () => {
    vi.stubEnv("RADAR_MODE", "hosted");
    for (const path of ["/briefing/fintech", "/briefing/fintech/2026-12-07", "/search?q=passkeys", "/learn", "/learn/2412.01234"]) {
      const res = call(path);
      expect(res.headers.get("location")).toBeNull();
      expect(res.headers.get("x-middleware-next")).toBe("1");
    }
  });
});
