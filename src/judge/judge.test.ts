import { describe, expect, it, vi } from "vitest";
import type { EvalPaper } from "@/evals/eval-set";
import { runEval } from "@/evals/run-eval";
import { buildPrompt, judgePaper, judgePapers } from "./judge";
import type { ModelAdapter } from "./model";

const good = {
  opportunity: 4, opportunityReason: "open code",
  commercial: 3, commercialReason: "some buyers",
  difficulty: 2, difficultyReason: "one GPU",
  barriers: 1, barriersReason: "none",
};
const mock = (...replies: string[]): ModelAdapter & { generateJson: ReturnType<typeof vi.fn> } => {
  const generateJson = vi.fn();
  replies.forEach((r) => generateJson.mockResolvedValueOnce(r));
  return { generateJson };
};
const paper = { id: "p1", title: "A $& title", abstract: "About it" };

describe("judge", () => {
  it("puts the rubric and the paper in the prompt", () => {
    const p = buildPrompt(paper);
    expect(p).toContain("Opportunity rubric");
    expect(p).toContain("A $& title");
    expect(p).not.toContain("{{");
  });

  it("returns validated scores and reasons", async () => {
    expect(await judgePaper(mock(JSON.stringify(good)), paper)).toEqual(good);
  });

  it.each([
    ["not JSON", "oops"],
    ["a score out of range", JSON.stringify({ ...good, barriers: 6 })],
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

  it("fails when the model output is invalid", async () => {
    await expect(runEval(mock("bad"), set, 1)).rejects.toThrow("judge output");
  });
});
