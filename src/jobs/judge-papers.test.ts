import { describe, expect, it } from "vitest";
import { ModelSetupError, type ModelAdapter } from "@/judge/model";
import { createStore } from "@/store";
import { openSqlite } from "@/store/sqlite";
import type { Paper } from "@/sources/arxiv/types";
import { FAILURES_IN_A_ROW, isQuotaError, judgeNewPapers } from "./judge-papers";

const good = JSON.stringify({
  opportunity: 4, opportunityReason: "open code", commercial: 3, commercialReason: "some buyers",
  difficulty: 2, difficultyReason: "one GPU", barriers: 1, barriersReason: "none",
});
const paper = (id: string, day: number): Paper => ({
  id, title: `Paper ${id}`, authors: ["A"], abstract: "About it", categories: ["cs.CR"],
  publishedAt: `2026-12-0${day}T10:00:00Z`, updatedAt: `2026-12-0${day}T10:00:00Z`, absUrl: `https://arxiv.org/abs/${id}`, pdfUrl: null,
});
// What the Gemini adapter throws once its retries are spent.
const quota = new Error("Gemini call failed (HTTP 429): Resource has been exhausted");

/** A model that answers `ok` times, then fails with `then`. */
const model = (ok: number, then: Error): ModelAdapter => {
  let n = 0;
  return { generateJson: async () => { if (n++ < ok) return good; throw then; } };
};

async function storeWith(count: number) {
  const store = createStore(openSqlite(":memory:"));
  await store.migrate();
  await store.savePapers(Array.from({ length: count }, (_, k) => paper(`p${k}`, k + 1)));
  return store;
}

describe("judging new papers", () => {
  it("judges every paper the judge hasn't seen", async () => {
    const store = await storeWith(3);
    expect(await judgeNewPapers({ model: model(9, quota), store })).toEqual({ judged: 3, skipped: 0, waiting: 0, quotaReached: false });
    expect(await store.listPapersToJudge(10)).toEqual([]);
  });

  it("stops cleanly when the quota runs out, keeping what it judged", async () => {
    const store = await storeWith(4);
    const lines: string[] = [];
    expect(await judgeNewPapers({ model: model(2, quota), store, log: (l) => lines.push(l) })).toEqual({ judged: 2, skipped: 0, waiting: 2, quotaReached: true });
    expect(await store.listPapersToJudge(10)).toHaveLength(2);
    expect(lines.join("\n")).toContain("quota reached after 2 of 4");
  });

  it("counts the papers beyond the run's cap as waiting", async () => {
    const store = await storeWith(5);
    expect(await judgeNewPapers({ model: model(9, quota), store, limit: 3 })).toEqual({ judged: 3, skipped: 0, waiting: 2, quotaReached: false });
  });

  it("counts every unjudged paper as waiting when the quota runs out, not only those in the run", async () => {
    const store = await storeWith(5);
    expect(await judgeNewPapers({ model: model(1, quota), store, limit: 3 })).toEqual({ judged: 1, skipped: 0, waiting: 4, quotaReached: true });
  });

  it("fails the run when papers fail in a row", async () => {
    const store = await storeWith(FAILURES_IN_A_ROW + 2);
    await expect(judgeNewPapers({ model: model(1, new Error("Gemini call failed (HTTP 400): bad request")), store })).rejects.toThrow("HTTP 400");
    expect(await store.listPapersToJudge(10)).toHaveLength(FAILURES_IN_A_ROW + 1);
  });

  it("stops at once on a setup problem, rather than trying the next papers", async () => {
    const store = await storeWith(FAILURES_IN_A_ROW + 2);
    let calls = 0;
    const noCredential: ModelAdapter = { generateJson: async () => { calls++; throw new ModelSetupError("No Claude credential found."); } };
    await expect(judgeNewPapers({ model: noCredential, store })).rejects.toThrow("No Claude credential");
    expect(calls).toBe(1);
  });

  it("skips one paper with a bad reply and judges the rest", async () => {
    const store = await storeWith(4);
    // listPapersToJudge gives the newest first: p3 is first, and its reply is not JSON
    const picky: ModelAdapter = { generateJson: async (prompt) => (prompt.includes("Paper p3") ? "not json" : good) };
    const lines: string[] = [];
    expect(await judgeNewPapers({ model: picky, store, log: (l) => lines.push(l) })).toEqual({ judged: 3, skipped: 1, waiting: 1, quotaReached: false });
    expect((await store.listPapersToJudge(10)).map((p) => p.id)).toEqual(["p3"]);
    expect(lines.join("\n")).toContain("skipped paper p3: judge output is not valid JSON");
  });

  it("leaves papers outside today's industries alone", async () => {
    const store = await storeWith(2);
    await store.savePapers([{ ...paper("old-robotics", 9), categories: ["cs.RO"] }, { ...paper("both", 8), categories: ["cs.RO", "cs.SE"] }]);
    expect(await judgeNewPapers({ model: model(9, quota), store })).toEqual({ judged: 3, skipped: 0, waiting: 0, quotaReached: false });
    expect((await store.listPapersToJudge(10)).map((p) => p.id)).toEqual(["old-robotics"]);
    expect(await store.listPapersToJudge(10, [])).toEqual([]);
  });

  it("tells a quota error from others", () => {
    expect(isQuotaError(quota)).toBe(true);
    expect(isQuotaError(new Error("Gemini call failed (HTTP 500): oops"))).toBe(false);
    expect(isQuotaError("429")).toBe(false);
  });
});
