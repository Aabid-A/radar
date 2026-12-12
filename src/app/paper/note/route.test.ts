import { beforeAll, describe, expect, it } from "vitest";
import { POST } from "./route";

const proxied = { host: "127.0.0.1:3000", "x-forwarded-host": "mac.tail1234.ts.net" };

function post(headers: Record<string, string>, body: BodyInit = form()) {
  return POST(new Request("http://127.0.0.1:3000/paper/note", { method: "POST", headers, body }));
}

function form() {
  const f = new FormData();
  f.set("paper", "not-stored");
  f.set("note", "n");
  return f;
}

describe("POST /paper/note", () => {
  // a fresh empty database per request: an allowed request reaches saveNote and gets 422 (no such paper)
  beforeAll(() => {
    process.env.DATABASE_URL = "sqlite::memory:";
  });

  it("refuses a foreign Origin", async () => {
    expect((await post({ ...proxied, origin: "https://evil.example" })).status).toBe(403);
  });

  it("refuses Origin: null", async () => {
    expect((await post({ ...proxied, origin: "null" })).status).toBe(403);
  });

  it("lets a request with no Origin through to the note", async () => {
    expect((await post(proxied)).status).toBe(422);
  });

  it("lets the same origin through behind tailscale serve", async () => {
    expect((await post({ ...proxied, origin: "https://mac.tail1234.ts.net" })).status).toBe(422);
  });

  it("refuses a body that isn't a form", async () => {
    const res = await post({ ...proxied, origin: "https://mac.tail1234.ts.net", "content-type": "application/json" }, JSON.stringify({ paper: "x" }));
    expect(res.status).toBe(415);
  });

  it("answers 400 to a broken form", async () => {
    const res = await post({ ...proxied, "content-type": "multipart/form-data; boundary=x" }, "not multipart");
    expect(res.status).toBe(400);
  });
});
