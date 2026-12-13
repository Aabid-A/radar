import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openStoreFromEnv } from "@/store";

// The real PDF store, kept in a temporary folder, with arXiv replaced by `arxiv`
const arxiv = vi.hoisted(() => ({ fetchPdf: (async () => undefined) as (paper: { id: string }) => Promise<Uint8Array | undefined>, dir: "" }));
vi.mock("@/pdf/paper-pdfs", async () => {
  const { createPdfFiles } = await import("@/pdf/pdf-files");
  return { paperPdfs: { get: (paper: { id: string; pdfUrl: string | null }) => createPdfFiles({ dir: arxiv.dir, fetchPdf: (p) => arxiv.fetchPdf(p) }).get(paper) } };
});
const { GET } = await import("./route");

const PDF = new TextEncoder().encode("%PDF-1.7 fake");
const paper = (id: string) => ({ id, title: "T", authors: [], abstract: "", categories: [], publishedAt: "2024-12-01", updatedAt: "2024-12-01", absUrl: "", pdfUrl: null });

function get(id: string, headers: Record<string, string> = { host: "127.0.0.1:3001" }) {
  return GET(new Request(`http://127.0.0.1:3001/pdf/${id}`, { headers }), { params: Promise.resolve({ paperId: id.split("/") }) });
}

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "radar-pdf-route-"));
  arxiv.dir = join(dir, "pdfs");
  arxiv.fetchPdf = async () => PDF;
  vi.stubEnv("DATABASE_URL", `sqlite:${join(dir, "radar.db")}`);
  vi.stubEnv("RADAR_MODE", "personal");
  const store = openStoreFromEnv();
  await store.migrate();
  // listItems gives judged papers only
  await store.savePapers([paper("2412.01234"), paper("not-an-arxiv-id")]);
  const judged = { opportunity: 3, opportunityReason: "r", commercial: 3, commercialReason: "r", difficulty: 3, difficultyReason: "r", barriers: 3, barriersReason: "r" , scale: 5 as const};
  await store.saveScores("2412.01234", judged);
  await store.saveScores("not-an-arxiv-id", judged);
  await store.close();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

describe("GET /pdf", () => {
  it("serves the PDF from Radar's copy, fetching it once", async () => {
    const fetchPdf = vi.fn(async () => PDF);
    arxiv.fetchPdf = fetchPdf;
    for (let i = 0; i < 2; i++) {
      const res = await get("2412.01234");
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("application/pdf");
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(PDF);
    }
    expect(fetchPdf).toHaveBeenCalledTimes(1);
  });

  it("answers 404 for a paper Radar doesn't have, or one arXiv has no PDF for", async () => {
    expect((await get("2499.99999")).status).toBe(404);
    arxiv.fetchPdf = async () => undefined;
    expect((await get("2412.01234")).status).toBe(404);
  });

  it("answers 502 when arXiv can't be reached", async () => {
    arxiv.fetchPdf = async () => {
      throw new Error("arXiv PDF request failed with status 503");
    };
    expect((await get("2412.01234")).status).toBe(502);
  });

  it("answers 404 for an id that isn't arXiv's, without fetching", async () => {
    const fetchPdf = vi.fn(async () => PDF);
    arxiv.fetchPdf = fetchPdf;
    expect((await get("not-an-arxiv-id")).status).toBe(404);
    expect(fetchPdf).not.toHaveBeenCalled();
  });

  it("answers 404 on the hosted site", async () => {
    vi.stubEnv("RADAR_MODE", "hosted");
    expect((await get("2412.01234")).status).toBe(404);
  });

  it("refuses another site's request, so it can't set off fetches from arXiv", async () => {
    const fetchPdf = vi.fn(async () => PDF);
    arxiv.fetchPdf = fetchPdf;
    expect((await get("2412.01234", { host: "127.0.0.1:3001", origin: "https://evil.example" })).status).toBe(403);
    expect((await get("2412.01234", { host: "127.0.0.1:3001", "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect(fetchPdf).not.toHaveBeenCalled();
    // the reader's own request, and the address typed in
    expect((await get("2412.01234", { host: "127.0.0.1:3001", "sec-fetch-site": "same-origin" })).status).toBe(200);
    expect((await get("2412.01234", { host: "127.0.0.1:3001", "sec-fetch-site": "none" })).status).toBe(200);
  });
});
