import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument } from "@cantoo/pdf-lib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mark } from "@/pdf/marks";
import { openStoreFromEnv } from "@/store";
import { PERSONAL_OWNER } from "../../feedback/owner";

// The real PDF store, kept in a temporary folder, with arXiv replaced by `arxiv`
const arxiv = vi.hoisted(() => ({ fetchPdf: (async () => undefined) as (paper: { id: string }) => Promise<Uint8Array | undefined>, dir: "" }));
vi.mock("@/pdf/paper-pdfs", async () => {
  const { createPdfFiles } = await import("@/pdf/pdf-files");
  return { paperPdfs: { get: (paper: { id: string; pdfUrl: string | null }) => createPdfFiles({ dir: arxiv.dir, fetchPdf: (p) => arxiv.fetchPdf(p) }).get(paper) } };
});
const { GET } = await import("./route");

const paper = (id: string, title: string) => ({ id, title, authors: [], abstract: "", categories: [], publishedAt: "2024-12-01", updatedAt: "2024-12-01", absUrl: "", pdfUrl: null });
const MARKS: Mark[] = [
  { id: "p1", page: 1, kind: "pen", colour: "blue", size: 2, points: [[10, 10, 0.5], [40, 30, 0.5]] },
  { id: "n1", page: 2, kind: "note", x: 50, y: 60, text: "Check this" },
];

function get(id: string, headers: Record<string, string> = { host: "127.0.0.1:3001" }) {
  return GET(new Request(`http://127.0.0.1:3001/export/${id}`, { headers }), { params: Promise.resolve({ paperId: id.split("/") }) });
}

let dir: string;
let source: Uint8Array;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "radar-export-route-"));
  arxiv.dir = join(dir, "pdfs");
  const doc = await PDFDocument.create();
  doc.addPage([200, 300]);
  doc.addPage([200, 300]);
  source = await doc.save();
  arxiv.fetchPdf = async () => source;
  vi.stubEnv("DATABASE_URL", `sqlite:${join(dir, "radar.db")}`);
  vi.stubEnv("RADAR_MODE", "personal");
  const store = openStoreFromEnv();
  await store.migrate();
  // listItems gives judged papers only
  await store.savePapers([paper("2412.01234", "Attention: “all” you need?"), paper("2412.05678", "Unread")]);
  const judged = { opportunity: 3, opportunityReason: "r", commercial: 3, commercialReason: "r", difficulty: 3, difficultyReason: "r", barriers: 3, barriersReason: "r" , scale: 5 as const};
  await store.saveScores("2412.01234", judged);
  await store.saveScores("2412.05678", judged);
  await store.saveMarks(PERSONAL_OWNER, "2412.01234", { add: MARKS, remove: [] });
  await store.close();
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dir, { recursive: true, force: true });
});

const listMarks = async () => {
  const store = openStoreFromEnv();
  try {
    return await store.listMarks(PERSONAL_OWNER, "2412.01234");
  } finally {
    await store.close();
  }
};

describe("GET /export", () => {
  it("downloads the paper with its marks, named after the paper", async () => {
    const res = await get("2412.01234");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toBe(
      `attachment; filename="Attention _all_ you need (marked up).pdf"; filename*=UTF-8''Attention%20%E2%80%9Call%E2%80%9D%20you%20need%20%28marked%20up%29.pdf`,
    );
    expect(res.headers.get("cache-control")).toBe("no-store");
    const pdf = new Uint8Array(await res.arrayBuffer());
    expect(res.headers.get("content-length")).toBe(String(pdf.byteLength));
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(2);
    expect(doc.getPage(1).node.Annots()?.size()).toBe(1);
  });

  it("leaves Radar's copy and the marks as they were", async () => {
    const before = await listMarks();
    await get("2412.01234");
    expect(new Uint8Array(await readFile(join(arxiv.dir, "2412.01234.pdf")))).toEqual(source);
    expect(await listMarks()).toEqual(before);
  });

  it("downloads a paper with no marks as its PDF", async () => {
    const res = await get("2412.05678");
    expect(res.status).toBe(200);
    expect((await PDFDocument.load(new Uint8Array(await res.arrayBuffer()))).getPageCount()).toBe(2);
  });

  it("answers 404 for a paper Radar doesn't have, or one arXiv has no PDF for, and 502 when arXiv can't be reached", async () => {
    expect((await get("2499.99999")).status).toBe(404);
    arxiv.fetchPdf = async () => {
      throw new Error("arXiv PDF request failed with status 503");
    };
    expect((await get("2412.01234")).status).toBe(502);
    arxiv.fetchPdf = async () => undefined;
    expect((await get("2412.01234")).status).toBe(404);
  });

  it("says the copy can't be read, plainly, when it isn't a PDF it can read", async () => {
    arxiv.fetchPdf = async () => new TextEncoder().encode("%PDF-1.7 broken");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await get("2412.01234");
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ reason: "unreadable" });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("says the PDF is locked when it is encrypted", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 300]);
    doc.encrypt({ userPassword: "secret", ownerPassword: "owner" });
    const locked = await doc.save();
    arxiv.fetchPdf = async () => locked;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await get("2412.01234");
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ reason: "locked" });
    warn.mockRestore();
  });

  it("refuses another site's request, and answers 404 on the hosted site", async () => {
    expect((await get("2412.01234", { host: "127.0.0.1:3001", origin: "https://evil.example" })).status).toBe(403);
    expect((await get("2412.01234", { host: "127.0.0.1:3001", "sec-fetch-site": "cross-site" })).status).toBe(403);
    vi.stubEnv("RADAR_MODE", "hosted");
    expect((await get("2412.01234")).status).toBe(404);
  });
});
