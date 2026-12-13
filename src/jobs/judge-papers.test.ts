import { describe, expect, it } from "vitest";
import { ModelSetupError, type ModelAdapter } from "@/judge/model";
import { createStore, type Store } from "@/store";
import { openSqlite } from "@/store/sqlite";
import type { Paper } from "@/sources/arxiv/types";
import { FAILURES_IN_A_ROW, isQuotaError, judgeNewPapers, rejudgePapers } from "./judge-papers";

const good = JSON.stringify({
  opportunity: 8, opportunityReason: "open code", commercial: 3, commercialReason: "some buyers",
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

describe("judging stored papers again on the 1-10 scale", () => {
  const onFive = {
    scale: 5 as const, opportunity: 4, opportunityReason: "old reason", commercial: 4, commercialReason: "old buyers",
    difficulty: 2, difficultyReason: "old difficulty", barriers: 1, barriersReason: "old barriers",
  };
  const owner = { anonId: "personal" };

  /** `count` papers judged on 1-5 at the start of December, plus whatever the owner gave them. */
  async function oldStore(count: number) {
    let now = new Date("2026-12-01T06:30:00Z");
    const store = createStore(openSqlite(":memory:"), () => now);
    await store.migrate();
    await store.savePapers(Array.from({ length: count }, (_, k) => paper(`p${k}`, k + 1)));
    for (let k = 0; k < count; k++) await store.saveScores(`p${k}`, onFive);
    now = new Date("2026-12-12T06:30:00Z");
    return store;
  }
  const byId = async (store: Store) => new Map((await store.listItems()).map((i) => [i.paper.id, i]));
  /** A model that records which paper each prompt was for. */
  const recording = (answer: (title: string) => string | Error) => {
    const asked: string[] = [];
    const m: ModelAdapter = {
      generateJson: async (prompt) => {
        const title = /Title: (.*)/.exec(prompt)![1]!;
        asked.push(title);
        const a = answer(title);
        if (a instanceof Error) throw a;
        return a;
      },
    };
    return { m, asked };
  };

  it("judges papers on 1-5 again, newest first, one call each, and keeps when each was first judged", async () => {
    const store = await oldStore(3);
    const { m, asked } = recording(() => good);
    expect(await rejudgePapers({ model: m, store })).toEqual({ rejudged: 3, skipped: 0, waiting: 0, quotaReached: false });
    expect(asked).toEqual(["Paper p2", "Paper p1", "Paper p0"]);
    const items = await byId(store);
    expect(items.get("p0")!.judged).toMatchObject({ scale: 10, opportunity: 8, opportunityReason: "open code" });
    expect([...items.values()].map((i) => i.judgedAt)).toEqual(Array(3).fill("2026-12-01T06:30:00.000Z"));
  });

  it("does as many as the run allows and leaves the rest waiting", async () => {
    const store = await oldStore(5);
    const { m, asked } = recording(() => good);
    expect(await rejudgePapers({ model: m, store, limit: 2 })).toEqual({ rejudged: 2, skipped: 0, waiting: 3, quotaReached: false });
    expect(asked).toEqual(["Paper p4", "Paper p3"]);
    expect(await rejudgePapers({ model: model(0, quota), store, limit: 0 })).toEqual({ rejudged: 0, skipped: 0, waiting: 3, quotaReached: false });
  });

  it("makes no calls once every paper is on the 1-10 scale", async () => {
    const store = await oldStore(2);
    await rejudgePapers({ model: model(9, quota), store });
    const { m, asked } = recording(() => good);
    expect(await rejudgePapers({ model: m, store })).toEqual({ rejudged: 0, skipped: 0, waiting: 0, quotaReached: false });
    expect(asked).toEqual([]);
  });

  it("stops cleanly when the quota runs out, and the papers it didn't reach keep their 1-5 scores", async () => {
    const store = await oldStore(4);
    const lines: string[] = [];
    expect(await rejudgePapers({ model: model(1, quota), store, log: (l) => lines.push(l) })).toEqual({ rejudged: 1, skipped: 0, waiting: 3, quotaReached: true });
    const items = await byId(store);
    expect(items.get("p3")!.judged.scale).toBe(10);
    for (const id of ["p0", "p1", "p2"]) expect(items.get(id)!.judged).toEqual(onFive);
    expect(lines.join("\n")).toContain("quota reached after 1 of 4");
  });

  it("never loses a paper's scores when its new reply fails the check: it keeps the old ones and waits", async () => {
    const store = await oldStore(3);
    const { m } = recording((title) => (title === "Paper p1" ? JSON.stringify({ ...JSON.parse(good), opportunity: 11 }) : good));
    expect(await rejudgePapers({ model: m, store })).toEqual({ rejudged: 2, skipped: 1, waiting: 1, quotaReached: false });
    expect((await byId(store)).get("p1")!.judged).toEqual(onFive);
    expect((await store.listPapersToRejudge(10, 10)).map((x) => x.id)).toEqual(["p1"]);
  });

  it("fails the run on failures in a row, keeping every paper's scores", async () => {
    const store = await oldStore(FAILURES_IN_A_ROW + 1);
    await expect(rejudgePapers({ model: model(0, new Error("Gemini call failed (HTTP 500)")), store })).rejects.toThrow("HTTP 500");
    for (const i of (await byId(store)).values()) expect(i.judged).toEqual(onFive);
  });

  it("leaves the owner's thumbs, saves, notes, hidden papers and marks as they were", async () => {
    const store = await oldStore(3);
    await store.saveFeedback(owner, "p0", "thumbs_up");
    await store.saveFeedback(owner, "p1", "save");
    await store.updateSaved(owner, "p1", { note: "build this", status: "building" });
    await store.hideItem(owner, "p2");
    await store.saveMarks(owner, "p1", { add: [{ id: "m1", page: 1, kind: "pen", colour: "ink", size: 2, points: [[1, 2, 0.5]] }], remove: [] });
    const before = { feedback: await store.listFeedback(owner), saved: await store.listSaved(owner), hidden: await store.listHidden(owner), marks: await store.listMarks(owner, "p1") };
    await rejudgePapers({ model: model(9, quota), store });
    expect({ feedback: await store.listFeedback(owner), saved: await store.listSaved(owner), hidden: await store.listHidden(owner), marks: await store.listMarks(owner, "p1") }).toEqual(before);
  });

  it("leaves papers outside today's industries on their old scale", async () => {
    const store = await oldStore(1);
    await store.savePapers([{ ...paper("robotics", 9), categories: ["cs.RO"] }]);
    await store.saveScores("robotics", onFive);
    expect(await rejudgePapers({ model: model(9, quota), store })).toEqual({ rejudged: 1, skipped: 0, waiting: 0, quotaReached: false });
    expect((await byId(store)).get("robotics")!.judged.scale).toBe(5);
  });
});
