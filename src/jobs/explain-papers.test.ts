import { describe, expect, it } from "vitest";
import { ModelSetupError } from "@/judge/model";
import { GOOD_ANSWER, PAGES, scriptedModel } from "@/learn/fixture";
import type { PdfResult } from "@/pdf/pdf-files";
import type { Paper } from "@/sources/arxiv/types";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import type { Judged } from "@/store/types";
import { explainPapers, explainSummaryLine, parseExplainArgs } from "./explain-papers";
import { FAILURES_IN_A_ROW } from "./judge-papers";

const good = JSON.stringify(GOOD_ANSWER);
const quota = new Error("Gemini call failed (HTTP 429): Resource has been exhausted");
const paper = (id: string, categories = ["cs.SE"]): Paper => ({
  id, title: `Paper ${id}`, authors: ["A"], abstract: "About it", categories,
  publishedAt: "2026-12-01T10:00:00Z", updatedAt: "2026-12-01T10:00:00Z", absUrl: `https://arxiv.org/abs/${id}`, pdfUrl: null,
});
const scores = (opportunity: number): Judged => ({
  scale: 10, opportunity, opportunityReason: "r", commercial: opportunity, commercialReason: "r",
  difficulty: 5, difficultyReason: "r", barriers: 5, barriersReason: "r",
});

/** A store with these papers judged at these opportunity scores, and one paper never judged. */
async function storeWith(judged: Record<string, number>, extra: Paper[] = []) {
  const store = createStore(openSqlite(":memory:"));
  await store.migrate();
  await store.savePapers([...Object.keys(judged).map((id) => paper(id)), ...extra, paper("unjudged")]);
  for (const [id, score] of Object.entries(judged)) await store.saveScores(id, scores(score));
  return store;
}

/** PDFs for every paper, except those named, which arXiv doesn't have. Records which papers were fetched. */
function pdfs(missing: string[] = []) {
  const asked: string[] = [];
  return {
    asked,
    get: async (p: Pick<Paper, "id">): Promise<PdfResult> => (asked.push(p.id), missing.includes(p.id) ? { missing: "not-at-source" } : { pdf: new Uint8Array([1]) }),
  };
}
const readPages = async () => PAGES;

describe("giving judged papers their breakdowns", () => {
  it("makes them best scores first, keeps each with its checked quotes, and counts the quotes found", async () => {
    const store = await storeWith({ low: 3, high: 9, mid: 6 });
    const files = pdfs();
    const lines: string[] = [];
    const r = await explainPapers({ model: scriptedModel(good), store, pdfs: files, readPages, log: (l) => lines.push(l) });
    expect(r).toEqual({ explained: 3, skipped: 0, waiting: 0, quotaReached: false, quotes: { found: 12, of: 18 } });
    expect(files.asked).toEqual(["high", "mid", "low"]);
    const kept = await store.getBreakdown("high");
    expect(kept?.pages).toBe(3);
    expect(kept?.breakdown.steps[0]!.place).toEqual({ page: 2, quote: "Our method first samples candidate plans from the base model." });
    expect(kept?.breakdown.steps[2]!.place).toBeNull();
    expect(lines).toContain("high: breakdown made, 4 of 6 quotes found on their pages (3 pages)");
    expect(await store.getBreakdown("unjudged")).toBeUndefined();
  });

  it("makes each once: a paper with a breakdown is never sent again", async () => {
    const store = await storeWith({ a: 5, b: 4 });
    await explainPapers({ model: scriptedModel(good), store, pdfs: pdfs(), readPages, limit: 1 });
    const before = await store.getBreakdown("a");
    const model = scriptedModel(good);
    const files = pdfs();
    expect((await explainPapers({ model, store, pdfs: files, readPages })).explained).toBe(1);
    expect(files.asked).toEqual(["b"]);
    expect(model.calls()).toBe(1);
    expect(await explainPapers({ model, store, pdfs: files, readPages, paperIds: ["a", "b"] })).toMatchObject({ explained: 0 });
    expect(model.calls()).toBe(1);
    expect(await store.getBreakdown("a")).toEqual(before);
  });

  it("keeps to the limit and counts the rest as waiting", async () => {
    const store = await storeWith({ a: 5, b: 4, c: 3 });
    expect(await explainPapers({ model: scriptedModel(good), store, pdfs: pdfs(), readPages, limit: 2 })).toMatchObject({ explained: 2, waiting: 1 });
  });

  it("makes just the papers named, judged ones only, and says why it skipped the others", async () => {
    const store = await storeWith({ a: 9, b: 4, c: 3 });
    const files = pdfs();
    const lines: string[] = [];
    await explainPapers({ model: scriptedModel(good), store, pdfs: files, readPages, paperIds: ["c", "unjudged", "nope"], log: (l) => lines.push(l) });
    expect(files.asked).toEqual(["c"]);
    expect(lines).toContain("skipped unjudged: no judged paper has that id");
  });

  it("stops at the first quota error, keeping what it made", async () => {
    const store = await storeWith({ a: 9, b: 8, c: 7 });
    const model = scriptedModel(good, quota);
    expect(await explainPapers({ model, store, pdfs: pdfs(), readPages })).toMatchObject({ explained: 1, quotaReached: true, waiting: 2 });
    expect(model.calls()).toBe(2);
    expect(await store.listBreakdownIds()).toEqual(new Set(["a"]));
  });

  it("skips a paper with no PDF without a model call", async () => {
    const store = await storeWith({ a: 9, b: 8 });
    const model = scriptedModel(good);
    expect(await explainPapers({ model, store, pdfs: pdfs(["a"]), readPages })).toMatchObject({ explained: 1, skipped: 1 });
    expect(model.calls()).toBe(1);
  });

  it("skips a paper whose PDF has no text, without a model call", async () => {
    const store = await storeWith({ a: 9 });
    const model = scriptedModel(good);
    expect(await explainPapers({ model, store, pdfs: pdfs(), readPages: async () => ["", " \n"] })).toMatchObject({ explained: 0, skipped: 1 });
    expect(model.calls()).toBe(0);
  });

  it("skips a paper whose answers fail the schema twice, keeping nothing, and goes on", async () => {
    const store = await storeWith({ a: 9, b: 8 });
    const model = scriptedModel("bad", "bad", good);
    expect(await explainPapers({ model, store, pdfs: pdfs(), readPages })).toMatchObject({ explained: 1, skipped: 1 });
    expect(await store.listBreakdownIds()).toEqual(new Set(["b"]));
    expect(await store.listBreakdownFailures()).toEqual(new Map([["a", 1]]));
  });

  it("ends the pass with a plain reason after failures in a row, or a setup problem, never throwing", async () => {
    const ids = Object.fromEntries(Array.from({ length: FAILURES_IN_A_ROW + 1 }, (_, k) => [`p${k}`, 5]));
    const model = scriptedModel("bad");
    const r = await explainPapers({ model, store: await storeWith(ids), pdfs: pdfs(), readPages });
    expect(r).toMatchObject({ explained: 0, skipped: FAILURES_IN_A_ROW, stopped: expect.stringMatching(/^3 papers failed in a row, the last: two answers failed/) });
    expect(model.calls()).toBe(2 * FAILURES_IN_A_ROW);
    const setup = await explainPapers({ model: scriptedModel(new ModelSetupError("GEMINI_API_KEY is missing.\nAdd it.")), store: await storeWith({ a: 9, b: 8 }), pdfs: pdfs(), readPages });
    expect(setup).toMatchObject({ explained: 0, skipped: 0, stopped: "GEMINI_API_KEY is missing." });
  });

  it("starts counting failures in a row again after a paper skipped for having no PDF", async () => {
    const store = await storeWith({ a: 9, b: 8, c: 7, d: 6 });
    const r = await explainPapers({ model: scriptedModel("bad"), store, pdfs: pdfs(["b"]), readPages });
    expect(r.stopped).toBeUndefined();
    expect(r.skipped).toBe(4);
  });

  it("leaves a paper alone once its answers failed the check 3 times, unless it is named", async () => {
    const store = await storeWith({ a: 9, b: 8 });
    const bad = () => scriptedModel("bad", "bad", good);
    for (let run = 1; run <= 3; run++) {
      const files = pdfs();
      await explainPapers({ model: bad(), store, pdfs: files, readPages, limit: 1 });
      expect(files.asked).toEqual(["a"]);
    }
    expect((await store.listBreakdownFailures()).get("a")).toBe(3);
    const files = pdfs();
    expect(await explainPapers({ model: scriptedModel(good), store, pdfs: files, readPages })).toMatchObject({ explained: 1, waiting: 0 });
    expect(files.asked).toEqual(["b"]);
    expect(await explainPapers({ model: scriptedModel(good), store, pdfs: pdfs(), readPages, paperIds: ["a"] })).toMatchObject({ explained: 1 });
  });

  it("leaves out papers outside today's industries unless named", async () => {
    const store = await storeWith({}, [paper("robotics", ["cs.RO"])]);
    await store.saveScores("robotics", scores(9));
    expect(await explainPapers({ model: scriptedModel(good), store, pdfs: pdfs(), readPages })).toMatchObject({ explained: 0, waiting: 0 });
    expect(await explainPapers({ model: scriptedModel(good), store, pdfs: pdfs(), readPages, paperIds: ["robotics"] })).toMatchObject({ explained: 1 });
  });
});

describe("explain:papers arguments", () => {
  it("takes a limit and paper ids", () => {
    expect(parseExplainArgs([])).toEqual({});
    expect(parseExplainArgs(["--limit", "5"])).toEqual({ limit: 5 });
    expect(parseExplainArgs(["--limit=5", "2612.09996", "cs/0501001"])).toEqual({ limit: 5, paperIds: ["2612.09996", "cs/0501001"] });
  });

  it("refuses a bad limit or an unknown option", () => {
    expect(() => parseExplainArgs(["--limit"])).toThrow(/--limit/);
    expect(() => parseExplainArgs(["--limit", "0"])).toThrow(/--limit/);
    expect(() => parseExplainArgs(["--limit=2.5"])).toThrow(/--limit/);
    expect(() => parseExplainArgs(["--all"])).toThrow(/Unknown option/);
  });
});

describe("the Explain summary line", () => {
  it("says what was made, the quotes found, what is left and why it stopped, leaving out what is zero", () => {
    expect(explainSummaryLine({ explained: 5, skipped: 1, waiting: 380, quotaReached: true, quotes: { found: 40, of: 45 } })).toBe(
      "5 papers given breakdowns, 40 of 45 quotes found on their pages (89%), 1 skipped, 380 judged papers still without one, the model's quota is used up for now",
    );
    expect(explainSummaryLine({ explained: 0, skipped: 0, waiting: 0, quotaReached: false, quotes: { found: 0, of: 0 }, stopped: "no model key" })).toBe(
      "0 papers given breakdowns, stopped: no model key",
    );
  });
});
