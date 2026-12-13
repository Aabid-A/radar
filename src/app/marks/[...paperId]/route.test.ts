import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openStoreFromEnv } from "@/store";
import { PERSONAL_OWNER } from "@/app/feedback/owner";
import { POST } from "./route";

const host = { host: "127.0.0.1:3001", origin: "http://127.0.0.1:3001" };
const stroke = { id: "m1", page: 2, kind: "pen", colour: "red", size: 2, points: [[100, 200, 0.4], [120, 210, 0.7]] };
const params = (id: string) => ({ params: Promise.resolve({ paperId: id.split("/") }) });

function post(body: unknown, headers: Record<string, string> = host, id = "2412.01234") {
  return POST(
    new Request(`http://127.0.0.1:3001/marks/${id}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }),
    params(id),
  );
}

async function list(id = "2412.01234") {
  const store = openStoreFromEnv();
  try {
    return await store.listMarks(PERSONAL_OWNER, id);
  } finally {
    await store.close();
  }
}

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "radar-marks-"));
  vi.stubEnv("DATABASE_URL", `sqlite:${join(dir, "radar.db")}`);
  vi.stubEnv("RADAR_MODE", "personal");
  const store = openStoreFromEnv();
  await store.migrate();
  await store.savePapers([
    { id: "2412.01234", title: "T", authors: [], abstract: "", categories: [], publishedAt: "2024-12-01", updatedAt: "2024-12-01", absUrl: "", pdfUrl: null },
  ]);
  await store.close();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

describe("/marks", () => {
  it("saves a change, so a reload or another device finds the marks", async () => {
    expect((await post({ add: [stroke], remove: [] })).status).toBe(204);
    expect(await list()).toEqual([stroke]);
    expect((await post({ add: [], remove: ["m1"] })).status).toBe(204);
    expect(await list()).toEqual([]);
  });

  it("saves a typed note at its spot, at the longest text it takes, and refuses one past it or empty", async () => {
    const note = { id: "n1", page: 3, kind: "note", x: 72.25, y: 540.5, text: "é".repeat(4000) };
    expect((await post({ add: [note], remove: [] })).status).toBe(204);
    expect(await list()).toEqual([note]);
    expect((await post({ add: [{ ...note, id: "n2", text: "é".repeat(4001) }], remove: [] })).status).toBe(422);
    expect((await post({ add: [{ ...note, id: "n3", text: "  \n " }], remove: [] })).status).toBe(422);
    expect(await list()).toEqual([note]);
  });

  it("refuses a foreign Origin, a body that isn't JSON, and a bad mark", async () => {
    expect((await post({ add: [stroke], remove: [] }, { ...host, origin: "https://evil.example" })).status).toBe(403);
    const form = await POST(new Request("http://127.0.0.1:3001/marks/2412.01234", { method: "POST", headers: host, body: new URLSearchParams({ a: "b" }) }), params("2412.01234"));
    expect(form.status).toBe(415);
    expect((await post({ add: [{ ...stroke, kind: "laser" }], remove: [] })).status).toBe(422);
    expect(await list()).toEqual([]);
  });

  it("logs a refused save on the laptop, with the paper but not the marks, so a tab closed meanwhile loses it with a word", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await post({ add: [{ ...stroke, kind: "laser", text: "private words" }], remove: [] })).status).toBe(422);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toMatch(/2412\.01234.*422/);
    expect(warn.mock.calls[0]![0]).not.toMatch(/private words/);
    warn.mockRestore();
  });

  it("keeps no marks for a paper Radar doesn't have", async () => {
    expect((await post({ add: [stroke], remove: [] }, host, "2499.99999")).status).toBe(404);
  });

  it("answers 404 on the hosted site", async () => {
    vi.stubEnv("RADAR_MODE", "hosted");
    expect((await post({ add: [stroke], remove: [] })).status).toBe(404);
  });
});
