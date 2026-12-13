import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GOOD_ANSWER } from "@/learn/fixture";
import type { Breakdown } from "@/learn/types";
import { openStoreFromEnv } from "@/store";
import { PERSONAL_OWNER } from "../../feedback/owner";
import { breakdownMaker } from "../maker";
import { GET, POST } from "./route";

const host = { host: "127.0.0.1:3001", origin: "http://127.0.0.1:3001" };
const params = (id: string) => ({ params: Promise.resolve({ paperId: id.split("/") }) });
const post = (id: string, headers: Record<string, string> = host) => POST(new Request(`http://127.0.0.1:3001/breakdown/${id}`, { method: "POST", headers }), params(id));
const get = (id: string, headers: Record<string, string> = host) => GET(new Request(`http://127.0.0.1:3001/breakdown/${id}`, { headers }), params(id));
const paper = (id: string) => ({ id, title: "T", authors: [], abstract: "", categories: ["cs.SE"], publishedAt: "2026-12-01", updatedAt: "2026-12-01", absUrl: "", pdfUrl: null });
const breakdown: Breakdown = { ...GOOD_ANSWER, steps: [], keyTerms: [{ term: "Verifier", explanation: "A checker. It scores.", place: { page: 2, quote: "The verifier ranks plans." } }] };

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "radar-breakdown-"));
  vi.stubEnv("DATABASE_URL", `sqlite:${join(dir, "radar.db")}`);
  vi.stubEnv("RADAR_MODE", "personal");
  const store = openStoreFromEnv();
  await store.migrate();
  await store.savePapers([paper("2612.00001"), paper("2612.00002"), paper("2612.00003")]);
  for (const id of ["2612.00001", "2612.00002"]) {
    await store.saveScores(id, { scale: 10, opportunity: 5, opportunityReason: "r", commercial: 5, commercialReason: "r", difficulty: 5, difficultyReason: "r", barriers: 5, barriersReason: "r" });
  }
  await store.saveBreakdown("2612.00001", breakdown, 12);
  await store.close();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

describe("/breakdown", () => {
  it("gives a ready breakdown with its pages", async () => {
    const res = await get("2612.00001");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ status: "ready", breakdown, pages: 12 });
  });

  it("says how one that isn't ready stands, and never starts one", async () => {
    const start = vi.spyOn(breakdownMaker, "start");
    vi.spyOn(breakdownMaker, "status").mockReturnValue({ status: "making" });
    expect(await (await get("2612.00002")).json()).toEqual({ status: "making" });
    expect(start).not.toHaveBeenCalled();
  });

  it("is not found for a paper that isn't judged, or on the hosted site", async () => {
    expect((await get("2612.00003")).status).toBe(404);
    expect((await get("2612.99999")).status).toBe(404);
    vi.stubEnv("RADAR_MODE", "hosted");
    expect((await get("2612.00001")).status).toBe(404);
  });

  it("refuses another site", async () => {
    expect((await get("2612.00001", { ...host, origin: "https://elsewhere.example", "sec-fetch-site": "cross-site" })).status).toBe(403);
  });

  it("starts one on a POST from the open reader, and answers how it stands", async () => {
    const start = vi.spyOn(breakdownMaker, "start").mockImplementation(() => {});
    vi.spyOn(breakdownMaker, "status").mockReturnValue({ status: "making" });
    const res = await post("2612.00002");
    expect(await res.json()).toEqual({ status: "making" });
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ id: "2612.00002" }));
  });

  it("starts none on a POST for a paper that has one, isn't judged, or from another site", async () => {
    const start = vi.spyOn(breakdownMaker, "start").mockImplementation(() => {});
    expect(await (await post("2612.00001")).json()).toMatchObject({ status: "ready", pages: 12 });
    expect((await post("2612.00003")).status).toBe(404);
    expect((await post("2612.00002", { ...host, origin: "https://elsewhere.example" })).status).toBe(403);
    expect(start).not.toHaveBeenCalled();
  });

  it("notes the opening on a POST from the open reader, but not on a GET or from another site", async () => {
    vi.spyOn(breakdownMaker, "start").mockImplementation(() => {});
    const openings = async () => {
      const store = openStoreFromEnv();
      try {
        return [...(await store.listOpenings(PERSONAL_OWNER)).keys()];
      } finally {
        await store.close();
      }
    };
    await get("2612.00001");
    await post("2612.00002", { ...host, origin: "https://elsewhere.example" });
    expect(await openings()).toEqual([]);
    await post("2612.00001");
    await post("2612.00003");
    expect(await openings()).toEqual(["2612.00001"]);
  });
});
