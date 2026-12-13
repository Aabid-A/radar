import { describe, expect, it, vi } from "vitest";
import type { EvalPaper } from "@/evals/eval-set";
import { runEval } from "@/evals/run-eval";
import { buildPrompt, JUDGED_SCHEMA, judgePaper, judgePapers, parseJudged } from "./judge";
import type { ModelAdapter } from "./model";

const good = {
  opportunity: 8, opportunityReason: "open code",
  commercial: 3, commercialReason: "some buyers",
  difficulty: 2, difficultyReason: "one GPU",
  barriers: 1, barriersReason: "none",
};
/** A reply the 1-10 judge gave in the trial (PR #138), extra key included. */
const trialReply = JSON.stringify({
  opportunity: 9, opportunityReason: "Unlocks advanced LLM reasoning via pure RL without human demonstrations.",
  commercial: 8, commercialReason: "Enterprises already spend large sums on foundation models.",
  difficulty: 10, difficultyReason: "Requires large-scale compute clusters.",
  barriers: 5, barriersReason: "Massive compute and data requirements limit replication.",
  reason: "Unlocks pure RL reasoning for LLMs, but needs massive compute.",
});
const mock = (...replies: string[]): ModelAdapter & { generateJson: ReturnType<typeof vi.fn> } => {
  const generateJson = vi.fn();
  replies.forEach((r) => generateJson.mockResolvedValueOnce(r));
  return { generateJson };
};
const paper = { id: "p1", title: "A $& title", abstract: "About it" };

describe("judge", () => {
  it("puts the rubric and the paper in the prompt", () => {
    const p = buildPrompt(paper);
    expect(p).toContain("Rubric: scores from 1 to 10");
    expect(p).toContain("Every score is a whole number from 1 to 10");
    expect(p).toContain("A $& title");
    expect(p).not.toContain("{{");
  });

  it("returns validated scores and reasons, marked as on the 1-10 scale", async () => {
    expect(await judgePaper(mock(JSON.stringify(good)), paper)).toEqual({ ...good, scale: 10 });
  });

  it("accepts every whole number from 1 to 10, and a real reply from the trial, leaving out keys it doesn't know", () => {
    for (let n = 1; n <= 10; n++) expect(parseJudged(JSON.stringify({ ...good, opportunity: n, barriers: n })).opportunity).toBe(n);
    expect(parseJudged(trialReply)).toEqual({
      scale: 10, opportunity: 9, opportunityReason: "Unlocks advanced LLM reasoning via pure RL without human demonstrations.",
      commercial: 8, commercialReason: "Enterprises already spend large sums on foundation models.",
      difficulty: 10, difficultyReason: "Requires large-scale compute clusters.",
      barriers: 5, barriersReason: "Massive compute and data requirements limit replication.",
    });
  });

  it("asks the model for whole numbers from 1 to 10", () => {
    expect(JUDGED_SCHEMA.properties).toMatchObject({ commercial: { type: "integer", enum: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] } });
  });

  it.each([
    ["not JSON", "oops"],
    ["a score above 10", JSON.stringify({ ...good, barriers: 11 })],
    ["a score of 0", JSON.stringify({ ...good, commercial: 0 })],
    ["a negative score", JSON.stringify({ ...good, opportunity: -3 })],
    ["a score as text", JSON.stringify({ ...good, difficulty: "7" })],
    ["a fractional score", JSON.stringify({ ...good, difficulty: 2.5 })],
    ["a missing reason", JSON.stringify({ ...good, opportunityReason: "" })],
    ["partial output", JSON.stringify({ opportunity: 4, opportunityReason: "x" })],
  ])("rejects %s", async (_n, reply) => {
    await expect(judgePaper(mock(reply), paper)).rejects.toThrow("judge output");
  });

  it("caps papers per run and names the paper that failed", async () => {
    const model = mock(JSON.stringify(good), JSON.stringify(good));
    const papers = [1, 2, 3].map((n) => ({ ...paper, id: `p${n}` }));
    expect((await judgePapers(model, papers, 2)).size).toBe(2);
    await expect(judgePapers(mock("bad"), papers, 2)).rejects.toThrow("paper p1");
  });
});

describe("runEval", () => {
  const set = [5, 4, 2, 1].map((o, i): EvalPaper => ({
    id: `e${i}`, title: `T${i}`, abstract: `A${i}`, link: "", source: "seed",
    opportunity: o, difficulty: 3, barriers: null, why: "w",
  }));
  // a judge that agrees with the owner: scores by the abstract's index
  const agreeing: ModelAdapter = {
    async generateJson(prompt) {
      const i = Number(/Abstract: A(\d)/.exec(prompt)![1]);
      return JSON.stringify({ ...good, opportunity: [5, 4, 2, 1][i] });
    },
  };

  it("measures each run and summarizes", async () => {
    const s = await runEval(agreeing, set, 2);
    expect(s).toMatchObject({ score: 100, spread: 0, top5: 1, papers: 4 });
    expect(s.runs).toHaveLength(2);
  });

  it("compares orders, so a 1-10 judge that ranks like the owner's 1-5 ratings scores full marks", async () => {
    const onTen: ModelAdapter = {
      async generateJson(prompt) {
        const i = Number(/Abstract: A(\d)/.exec(prompt)![1]);
        return JSON.stringify({ ...good, opportunity: [10, 8, 3, 2][i] });
      },
    };
    expect(await runEval(onTen, set, 1)).toMatchObject({ score: 100, top5: 1 });
  });

  it("fails when the model output is invalid", async () => {
    await expect(runEval(mock("bad"), set, 1)).rejects.toThrow("judge output");
  });
});
