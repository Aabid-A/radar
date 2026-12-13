import { describe, expect, it } from "vitest";
import { refusal } from "./use-export";

describe("why an export was refused", () => {
  it("is arXiv out of reach on a 502, not the laptop", async () => {
    expect(await refusal(new Response(null, { status: 502 }))).toBe("no-copy");
  });

  it("is the PDF itself on a 422 that says why", async () => {
    expect(await refusal(Response.json({ reason: "locked" }, { status: 422 }))).toBe("locked");
    expect(await refusal(Response.json({ reason: "unreadable" }, { status: 422 }))).toBe("unreadable");
  });

  it("is a plain failure otherwise", async () => {
    expect(await refusal(new Response(null, { status: 500 }))).toBe("failed");
    expect(await refusal(Response.json({ reason: "other" }, { status: 422 }))).toBe("failed");
  });
});
