import { describe, expect, it } from "vitest";
import { MISSING_CREDENTIAL, ModelSetupError } from "@/judge/model";
import { failureLine, runUpdate, updateOutcome, type UpdateSteps } from "./update";

const ok: UpdateSteps = {
  importPapers: async () => ({ fetched: 40, added: 12, skipped: 28 }),
  judge: async () => ({ judged: 12, skipped: 0, waiting: 0, quotaReached: false }),
  enrich: async () => ({ enriched: 9, notFound: 3, retried: 0 }),
};

describe("runUpdate", () => {
  it("runs import, judge and enrich and reports each", async () => {
    const r = await runUpdate(ok);
    expect(r.ok).toBe(true);
    expect(r.lines).toEqual([
      "Import: 12 new papers (40 fetched, 28 already stored)",
      "Judge: 12 papers judged",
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
      enrich: async () => (order.push("enrich"), ok.enrich()),
    });
    expect(order).toEqual(["import", "judge", "enrich"]);
    expect(r.ok).toBe(false);
    expect(r.lines[0]).toBe("Import: failed (arXiv did not answer). Run `npm run update` again later.");
    expect(r.lines[1]).toBe("Judge: 12 papers judged");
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

  it("shortens long errors", () => {
    expect(failureLine("Enrich", new Error("x".repeat(500)))).toBe(`Enrich: failed (${"x".repeat(160)}…). Run \`npm run update\` again later.`);
  });
});
