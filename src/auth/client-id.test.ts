import { describe, expect, it } from "vitest";
import { clientIdFromHeaders } from "./client-id";

const from = (h: Record<string, string>) => clientIdFromHeaders((n) => h[n] ?? null);

describe("clientIdFromHeaders", () => {
  it("uses the last forwarded hop, not a forged first one", () => {
    expect(from({ "x-forwarded-for": "6.6.6.6, 1.2.3.4" })).toBe(from({ "x-forwarded-for": "9.9.9.9, 1.2.3.4" }));
    expect(from({ "x-forwarded-for": "1.2.3.4" })).not.toBe(from({ "x-forwarded-for": "5.6.7.8" }));
  });
  it("falls back to x-real-ip, then to undefined", () => {
    expect(from({ "x-real-ip": "1.2.3.4" })).toBe(from({ "x-forwarded-for": "1.2.3.4" }));
    expect(from({})).toBeUndefined();
  });
  it("does not expose the raw address", () => {
    expect(from({ "x-real-ip": "1.2.3.4" })).not.toContain("1.2.3.4");
  });
});
