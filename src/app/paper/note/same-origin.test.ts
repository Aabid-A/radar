import { describe, expect, it } from "vitest";
import { isSameOrigin } from "./same-origin";

const check = (h: Record<string, string>) => isSameOrigin(new Headers(h));

describe("isSameOrigin", () => {
  it("allows the same host", () => {
    expect(check({ origin: "http://localhost:3000", host: "localhost:3000" })).toBe(true);
  });

  it("refuses a foreign origin", () => {
    expect(check({ origin: "https://evil.example", host: "localhost:3000" })).toBe(false);
  });

  it("refuses an Origin that isn't a URL", () => {
    expect(check({ origin: "null", host: "localhost:3000" })).toBe(false);
    expect(check({ origin: "::", host: "localhost:3000" })).toBe(false);
  });

  it("allows a request with no Origin", () => {
    expect(check({ host: "localhost:3000" })).toBe(true);
  });

  it("compares with X-Forwarded-Host behind a proxy such as tailscale serve", () => {
    const proxied = { host: "127.0.0.1:3000", "x-forwarded-host": "mac.tail1234.ts.net" };
    expect(check({ ...proxied, origin: "https://mac.tail1234.ts.net" })).toBe(true);
    expect(check({ ...proxied, origin: "https://evil.example" })).toBe(false);
    expect(check({ ...proxied, origin: "http://127.0.0.1:3000" })).toBe(false);
  });

  it("uses the first X-Forwarded-Host when there are several", () => {
    expect(check({ origin: "https://a.example", host: "x", "x-forwarded-host": "a.example, b.example" })).toBe(true);
  });

  it("refuses when there is no host to compare with", () => {
    expect(check({ origin: "https://a.example" })).toBe(false);
  });
});
