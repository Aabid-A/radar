import { describe, expect, it } from "vitest";
import { ModelSetupError } from "@/judge/model";
import { BreakdownRejected } from "./breakdown";
import { createBreakdownMaker } from "./breakdown-maker";
import type { Explained } from "./explain";

const paper = { id: "2612.09996", title: "T", pdfUrl: null };
const made: Explained = { status: "exists" };

/** An explain step that waits until let go, counting its calls. */
function held(result: () => Promise<Explained>) {
  let calls = 0;
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  return { explain: async () => (calls++, await gate, result()), release: () => release(), calls: () => calls };
}

describe("making breakdowns for the reader", () => {
  it("starts at once, says it's making it, and makes one paper once however often it is opened", async () => {
    const step = held(async () => made);
    const maker = createBreakdownMaker({ explain: step.explain });
    expect(maker.status(paper.id)).toEqual({ status: "none" });
    maker.start(paper);
    maker.start(paper);
    expect(maker.status(paper.id)).toEqual({ status: "making" });
    step.release();
    await maker.settled(paper.id);
    expect(step.calls()).toBe(1);
    expect(maker.status(paper.id)).toEqual({ status: "none" });
  });

  it("says why it failed, in words for the reader, until the next open tries again", async () => {
    const cases: [unknown, string, RegExp][] = [
      [new Error("Gemini call failed (HTTP 429): exhausted"), "quota", /quota is used up/],
      [new ModelSetupError("GEMINI_API_KEY is missing"), "no-key", /no working model key/],
      [new BreakdownRejected("two answers failed"), "rejected", /didn't hold together/],
      [new Error("disk full at /some/path"), "error", /^Making it failed/],
    ];
    for (const [error, reason, why] of cases) {
      const errors: string[] = [];
      const maker = createBreakdownMaker({ explain: async () => Promise.reject(error), onError: (id) => errors.push(id) });
      maker.start(paper);
      await maker.settled(paper.id);
      const status = maker.status(paper.id);
      expect(status).toMatchObject({ status: "failed", reason, why: expect.stringMatching(why) });
      expect(JSON.stringify(status)).not.toContain("/some/path");
      expect(errors).toEqual([paper.id]);
    }
  });

  it("says why when there was nothing to read, and tries again on the next open", async () => {
    let result: Explained = { status: "no-text", reason: "no-pdf", why: "arXiv has no PDF for this paper." };
    const maker = createBreakdownMaker({ explain: async () => result });
    maker.start(paper);
    await maker.settled(paper.id);
    expect(maker.status(paper.id)).toEqual({ status: "failed", reason: "no-pdf", why: "arXiv has no PDF for this paper." });
    result = made;
    maker.start(paper);
    expect(maker.status(paper.id)).toEqual({ status: "making" });
    await maker.settled(paper.id);
    expect(maker.status(paper.id)).toEqual({ status: "none" });
  });
});
