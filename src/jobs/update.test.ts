import { describe, expect, it } from "vitest";
import { MISSING_CREDENTIAL, ModelSetupError } from "@/judge/model";
import { NO_EMBEDDING_KEY } from "./embed-papers";
import { failedResult, failureLine, failureReason, runUpdate, updateOutcome, type UpdateSteps } from "./update";

const ok: UpdateSteps = {
  importPapers: async () => ({ fetched: 40, added: 12, skipped: 28 }),
  judge: async () => ({ judged: 12, skipped: 0, waiting: 0, quotaReached: false }),
  rejudge: async () => ({ rejudged: 0, skipped: 0, waiting: 0, quotaReached: false }),
  embed: async () => ({ embedded: 12, failed: 0, waiting: 0, quotaReached: false }),
  enrich: async () => ({ enriched: 9, notFound: 3, retried: 0 }),
  explain: async () => ({ explained: 0, skipped: 0, waiting: 0, quotaReached: false, quotes: { found: 0, of: 0 } }),
  countWaiting: async () => 0,
};

describe("runUpdate", () => {
  it("runs import, judge, embed and enrich and reports each", async () => {
    const r = await runUpdate(ok);
    expect(r.ok).toBe(true);
    expect(r.lines).toEqual([
      "Import: 12 new papers (40 fetched, 28 already stored)",
      "Judge: 12 papers judged",
      "Embed: 12 papers given meaning vectors",
      "Enrich: 9 papers given citations and code, 3 not found yet",
    ]);
  });

  it("says when the quota ran out and what waits for the next update", async () => {
    const r = await runUpdate({ ...ok, judge: async () => ({ judged: 5, skipped: 1, waiting: 7, quotaReached: true }) });
    expect(r.ok).toBe(true);
    expect(r.lines[1]).toBe("Judge: 5 papers judged, 1 skipped, 7 wait for the next update, the model's quota is used up for now");
    expect(r.waiting).toBe(7);
  });

  it("keeps going after a failed step and reports the failure", async () => {
    const order: string[] = [];
    const r = await runUpdate({
      importPapers: async () => {
        order.push("import");
        throw new Error("arXiv did not answer");
      },
      judge: async () => (order.push("judge"), ok.judge()),
      rejudge: async () => (order.push("rejudge"), ok.rejudge()),
      embed: async () => (order.push("embed"), ok.embed()),
      enrich: async () => (order.push("enrich"), ok.enrich()),
      explain: async () => (order.push("explain"), ok.explain()),
      countWaiting: ok.countWaiting,
    });
    expect(order).toEqual(["import", "judge", "rejudge", "embed", "enrich", "explain"]);
    expect(r.ok).toBe(false);
    expect(r.lines[0]).toBe("Import: failed (arXiv did not answer). Run `npm run update` again later.");
    expect(r.lines[1]).toBe("Judge: 12 papers judged");
    expect(r.failed).toEqual({ step: "Import", reason: "arXiv did not answer" });
  });

  it("judges stored papers again after new ones, without making the run partial", async () => {
    const r = await runUpdate({ ...ok, rejudge: async () => ({ rejudged: 188, skipped: 2, waiting: 212, quotaReached: false }) });
    expect(r.lines[2]).toBe("Rejudge: 188 papers judged again on the 1-10 scale, 2 skipped, 212 wait for the next update");
    expect(r.waiting).toBe(0);
    expect(updateOutcome(r)).toBe("ok");
  });

  it("says when the quota ran out while judging again, and the run doesn't fail", async () => {
    const r = await runUpdate({ ...ok, rejudge: async () => ({ rejudged: 40, skipped: 0, waiting: 360, quotaReached: true }) });
    expect(r.lines[2]).toBe("Rejudge: 40 papers judged again on the 1-10 scale, 360 wait for the next update, the model's quota is used up for now");
    expect(updateOutcome(r)).toBe("ok");
  });

  it("says nothing about judging again once every paper is on the 1-10 scale", async () => {
    expect((await runUpdate(ok)).lines.some((l) => l.startsWith("Rejudge"))).toBe(false);
  });

  it("makes breakdowns last, after judging and judging again, and doesn't count the papers left as waiting", async () => {
    const order: string[] = [];
    const track = <T,>(name: string, run: () => Promise<T>) => async () => (order.push(name), run());
    const r = await runUpdate({
      importPapers: track("import", ok.importPapers),
      judge: track("judge", ok.judge),
      rejudge: track("rejudge", ok.rejudge),
      embed: track("embed", ok.embed),
      enrich: track("enrich", ok.enrich),
      explain: track("explain", async () => ({ explained: 5, skipped: 1, waiting: 380, quotaReached: true, quotes: { found: 40, of: 45 } })),
      countWaiting: ok.countWaiting,
    });
    expect(order).toEqual(["import", "judge", "rejudge", "embed", "enrich", "explain"]);
    expect(r.lines.at(-1)).toBe("Explain: 5 papers given breakdowns, 40 of 45 quotes found on their pages (89%), 1 skipped, 380 judged papers still without one, the model's quota is used up for now");
    expect(r.waiting).toBe(0);
    expect(updateOutcome(r)).toBe("ok");
  });

  it("makes no breakdowns when judging or judging again used up the quota or failed", async () => {
    let calls = 0;
    const explain = async () => (calls++, ok.explain());
    const spent = { judged: 5, skipped: 0, waiting: 7, quotaReached: true };
    await runUpdate({ ...ok, explain, judge: async () => spent });
    await runUpdate({ ...ok, explain, rejudge: async () => ({ rejudged: 5, skipped: 0, waiting: 300, quotaReached: true }) });
    await runUpdate({ ...ok, explain, judge: async () => { throw new Error("Gemini call failed (HTTP 500)"); } });
    await runUpdate({ ...ok, explain, rejudge: async () => { throw new Error("Gemini call failed (HTTP 500)"); } });
    expect(calls).toBe(0);
    await runUpdate({ ...ok, explain, rejudge: async () => ({ rejudged: 200, skipped: 0, waiting: 200, quotaReached: false }) });
    expect(calls).toBe(1);
  });

  it("never fails the run over breakdowns: an Explain step that throws or stops leaves the outcome to the other steps", async () => {
    const thrown = await runUpdate({ ...ok, explain: async () => { throw new Error("Gemini call failed (HTTP 500)"); } });
    expect(thrown.ok).toBe(true);
    expect(thrown.failed).toBeUndefined();
    expect(updateOutcome(thrown)).toBe("ok");
    expect(thrown.lines.at(-1)).toBe("Explain: stopped (Gemini call failed (HTTP 500)); the rest wait for the next update");
    const stopped = await runUpdate({
      ...ok,
      explain: async () => ({ explained: 0, skipped: 3, waiting: 40, quotaReached: false, quotes: { found: 0, of: 0 }, stopped: "3 papers failed in a row" }),
    });
    expect(updateOutcome(stopped)).toBe("ok");
    expect(stopped.lines.at(-1)).toBe("Explain: 0 papers given breakdowns, 3 skipped, 40 judged papers still without one, stopped: 3 papers failed in a row");
  });

  it("says nothing about breakdowns when there were none to make", async () => {
    expect((await runUpdate(ok)).lines.some((l) => l.startsWith("Explain"))).toBe(false);
  });

  it("leaves judging again for the next update when new papers used up the quota or judging failed", async () => {
    let calls = 0;
    const rejudge = async () => (calls++, ok.rejudge());
    const spent = await runUpdate({ ...ok, rejudge, judge: async () => ({ judged: 5, skipped: 0, waiting: 7, quotaReached: true }) });
    expect(spent.ok).toBe(true);
    const failed = await runUpdate({ ...ok, rejudge, judge: async () => { throw new Error("Gemini call failed (HTTP 500)"); } });
    expect(failed.lines.filter((l) => l.includes("failed"))).toHaveLength(1);
    expect(calls).toBe(0);
  });

  it("still counts the waiting papers when the judge step failed", async () => {
    const judge = async () => {
      throw new Error("Gemini call failed (HTTP 500)");
    };
    expect(await runUpdate({ ...ok, judge, countWaiting: async () => 220 })).toMatchObject({ ok: false, waiting: 220 });
    const closed = async () => {
      throw new Error("the database closed");
    };
    expect(await runUpdate({ ...ok, judge, countWaiting: closed })).toMatchObject({ ok: false, waiting: 0, failed: { step: "Judge" } });
  });

  it("ends normally when the embedding quota runs out, and the papers left don't make the run partial", async () => {
    const r = await runUpdate({ ...ok, embed: async () => ({ embedded: 40, failed: 0, waiting: 362, quotaReached: true }) });
    expect(r.lines[2]).toBe("Embed: 40 papers given meaning vectors, 362 wait for the next update, the embedding quota is used up for now");
    expect(r.ok).toBe(true);
    expect(updateOutcome(r)).toBe("ok");
  });

  it("says why no vectors were made when there is no Gemini key", async () => {
    const r = await runUpdate({ ...ok, embed: async () => ({ embedded: 0, failed: 0, waiting: 0, quotaReached: false, skipped: NO_EMBEDDING_KEY }) });
    expect(r.lines[2]).toBe("Embed: skipped (no GEMINI_API_KEY, and meaning vectors come from Gemini only)");
    expect(updateOutcome(r)).toBe("ok");
  });

  it("names only the first failed step", async () => {
    const fail = (m: string) => async () => {
      throw new Error(m);
    };
    const r = await runUpdate({ ...ok, judge: fail("API key not valid. Please pass a valid API key."), enrich: fail("fetch failed") });
    expect(r.failed).toEqual({ step: "Judge", reason: "Gemini rejected the key: check GEMINI_API_KEY in .env.local" });
  });

  it("names no failed step when every step worked", async () => {
    expect((await runUpdate(ok)).failed).toBeUndefined();
  });
});

describe("updateOutcome", () => {
  it("is ok when every step worked and nothing waits", async () => {
    expect(updateOutcome(await runUpdate(ok))).toBe("ok");
  });

  it("is partial when every step worked but papers wait for the next update", async () => {
    const r = await runUpdate({ ...ok, judge: async () => ({ judged: 5, skipped: 0, waiting: 7, quotaReached: true }) });
    expect(updateOutcome(r)).toBe("partial");
  });

  it("is failed when a step failed, even if papers also wait", async () => {
    const r = await runUpdate({
      ...ok,
      judge: async () => ({ judged: 5, skipped: 0, waiting: 7, quotaReached: true }),
      enrich: async () => {
        throw new Error("OpenAlex did not answer");
      },
    });
    expect(updateOutcome(r)).toBe("failed");
  });
});

describe("failureLine", () => {
  it("points at the key when Gemini rejects it", () => {
    const e = new Error('Gemini call failed (HTTP 400): {"error":{"message":"API key not valid. Please pass a valid API key."}}');
    expect(failureLine("Judge", e)).toBe("Judge: failed. Gemini rejected the key: check GEMINI_API_KEY in .env.local.");
  });

  it("shows a setup problem in full, with what to do", () => {
    const e = new ModelSetupError(MISSING_CREDENTIAL.claude);
    expect(failureLine("Judge", e)).toBe(`Judge: failed. ${MISSING_CREDENTIAL.claude}`);
  });

  it("gives a one-line reason of at most 120 characters for the run record", () => {
    expect(failureReason(new Error(`${"x".repeat(500)}\nsecond line`))).toBe(`${"x".repeat(119)}…`);
    expect(failureReason(new ModelSetupError(MISSING_CREDENTIAL.gemini))).toBe(MISSING_CREDENTIAL.gemini.split("\n")[0]);
  });

  it("builds a failed result for a run that failed outside the steps", () => {
    const r = failedResult("Setup", new Error("database is locked"));
    expect(r).toEqual({ ok: false, lines: ["Setup: failed (database is locked). Run `npm run update` again later."], waiting: 0, failed: { step: "Setup", reason: "database is locked" } });
    expect(updateOutcome(r)).toBe("failed");
  });

  it("shortens long errors", () => {
    expect(failureLine("Enrich", new Error("x".repeat(500)))).toBe(`Enrich: failed (${"x".repeat(160)}…). Run \`npm run update\` again later.`);
  });
});
