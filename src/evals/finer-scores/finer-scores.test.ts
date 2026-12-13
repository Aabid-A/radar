import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildPrompt, type Judged } from "@/judge/judge";
import type { ModelAdapter } from "@/judge/model";
import type { EvalPaper } from "../eval-set";
import type { Item } from "@/store/types";
import { checkGuides, measure, sharedWithOfficial, TUNE_POINTS, type Comparison } from "./compare";
import { buildFinerPrompt, parseFiner } from "./finer-judge";
import { sampleReport, trialReport } from "./report";
import { sampleItems } from "./sample";
import { savedReplies } from "./saved-replies";
import { runSampleTrial, runTrial } from "./trial";

// every score here is made up
const judged = (opportunity: number, commercial: number, difficulty: number, barriers: number): Judged => ({
  opportunity, opportunityReason: "o", commercial, commercialReason: "c", difficulty, difficultyReason: "d", barriers, barriersReason: "b",
});
const compared = (id: string, owner: number, current: Judged, finer: Judged): Comparison => ({ id, title: `T ${id}`, owner, current, finer });

const papers = [
  compared("a", 1, judged(1, 1, 2, 2), judged(1, 8, 3, 2)),
  compared("b", 2, judged(2, 2, 2, 2), judged(3, 2, 4, 5)),
  compared("c", 3, judged(2, 2, 2, 2), judged(5, 9, 4, 4)),
  compared("d", 4, judged(4, 4, 4, 4), judged(8, 3, 2, 1)),
  compared("e", 5, judged(3, 3, 1, 1), judged(9, 6, 5, 6)),
];

describe("comparison", () => {
  it("measures both scales the same way", () => {
    const current = measure(papers, "current");
    expect(current.correlation).toBeCloseTo(1);
    expect(current.sameScores).toBe(2); // b and c
    expect(current.sameCombined).toBe(2); // b and c: 6
    expect(current.ownerMatch).toBeCloseTo(0.872, 3);
    const finer = measure(papers, "finer");
    expect(finer.correlation).toBeCloseTo(-0.211, 3);
    expect(finer.sameScores).toBe(0);
    expect(finer.ownerMatch).toBe(1);
  });

  it("counts papers that share a combined score but not all four scores", () => {
    const m = measure([compared("a", 1, judged(1, 4, 1, 1), judged(1, 1, 1, 1)), compared("b", 2, judged(3, 1, 1, 1), judged(2, 2, 2, 2)), compared("c", 3, judged(5, 5, 1, 1), judged(3, 3, 3, 3))], "current");
    expect(m).toMatchObject({ sameScores: 0, sameCombined: 2 }); // 3+8-2 and 9+2-2
  });

  it("checks the three guides, each at its edge", () => {
    const now = { correlation: 0.88, sameScores: 4, sameCombined: 8, ownerMatch: 0.6 };
    const trial = { correlation: 0.69, sameScores: 2, sameCombined: 4, ownerMatch: 0.6 };
    expect(checkGuides(now, trial)).toEqual({ correlation: true, ties: true, ownerMatch: true });
    expect(checkGuides(now, { correlation: 0.7, sameScores: 2, sameCombined: 5, ownerMatch: 0.59 })).toEqual({ correlation: false, ties: false, ownerMatch: false });
  });

  it("doesn't call a score that never varies a low correlation", () => {
    const flat = papers.map((p) => ({ ...p, finer: judged(5, p.owner, 1, 1) }));
    expect(measure(flat, "finer").correlation).toBeNull();
    expect(checkGuides(measure(flat, "current"), measure(flat, "finer")).correlation).toBe(false);
  });

  it("reports the papers, the measures, the cost and the sample size", () => {
    const text = trialReport(papers, 11, { provider: "gemini", name: "made-up-model" });
    expect(text).toContain("| c | T c | 3 | 2 / 2 / 2 / 2 | 5 / 9 / 4 / 4 |");
    expect(text).toContain("11 model calls");
    expect(text).toContain("400 calls");
    expect(text).toContain("5 papers is a small sample");
  });

  it("mentions the free Gemini quota only when Gemini judged", () => {
    expect(trialReport(papers, 11, { provider: "gemini", name: "m" })).toContain("free Gemini quota");
    expect(trialReport(papers, 11, { provider: "claude", name: "m" })).not.toContain("Gemini");
  });
});

describe("trial reply check", () => {
  const reply = (opportunity: unknown) => JSON.stringify({ ...judged(1, 1, 1, 1), opportunity });

  it("accepts whole numbers from 1 to 10", () => {
    expect(parseFiner(reply(1)).opportunity).toBe(1);
    expect(parseFiner(reply(10)).opportunity).toBe(10);
  });

  it.each([0, 11, 7.5, "7", null, undefined])("rejects %s", (score) => {
    expect(() => parseFiner(reply(score))).toThrow("opportunity must be a whole number 1-10");
  });

  it("rejects a missing reason and text that isn't a JSON object", () => {
    expect(() => parseFiner(JSON.stringify({ ...judged(1, 1, 1, 1), barriersReason: " " }))).toThrow("barriersReason");
    expect(() => parseFiner("[]")).toThrow("not an object");
    expect(() => parseFiner("sorry")).toThrow("not valid JSON");
  });
});

describe("trial run", () => {
  let dir: string;
  beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), "finer-scores-"))));
  afterEach(() => rmSync(dir, { recursive: true }));

  const set = ["a", "b", "c"].map((id, i): EvalPaper => ({
    id, title: `T ${id}`, abstract: `About ${id} $&`, link: "", source: "sample", opportunity: i + 1, difficulty: 1, barriers: 1, why: "w",
  }));
  const live = new Set(set.map(buildPrompt));
  /** Answers each prompt on its own scale; `fail` may throw or give another answer for the nth call (from 1). */
  const fakeModel = (fail: (n: number) => string | undefined = () => undefined) => {
    const prompts: string[] = [];
    const model: ModelAdapter = {
      async generateJson(prompt) {
        prompts.push(prompt);
        return fail(prompts.length) ?? JSON.stringify(live.has(prompt) ? judged(2, 2, 2, 2) : judged(9, 4, 2, 2));
      },
    };
    return { model, prompts };
  };
  const run = async (model: ModelAdapter, name = "m") => {
    const lines: string[] = [];
    const result = await runTrial({ model, set, replies: savedReplies(join(dir, "r", "replies.json"), name), log: (l) => lines.push(l) });
    return { result, lines };
  };

  it("says how many calls it makes, then asks both prompts once per paper", async () => {
    const { model, prompts } = fakeModel();
    const { result, lines } = await run(model);
    expect(lines[0]).toContain("6 model calls");
    expect(prompts).toEqual(set.flatMap((p) => [buildPrompt(p), buildFinerPrompt(p)]));
    expect(result).toMatchObject({ done: true, calls: 6 });
    expect(result.done && result.papers[0]).toMatchObject({ id: "a", owner: 1, current: { opportunity: 2 }, finer: { opportunity: 9 } });
  });

  it("stops cleanly on a spent quota and carries on from the saved replies", async () => {
    const first = fakeModel((n) => {
      if (n === 4) throw new Error("Gemini call failed (HTTP 429): quota");
      return undefined;
    });
    expect((await run(first.model)).result).toEqual({ done: false, reason: "quota", missing: 3 });
    expect(first.prompts).toHaveLength(4);

    const second = fakeModel();
    const { result, lines } = await run(second.model);
    expect(lines[0]).toContain("3 already saved, so this run makes 3");
    expect(second.prompts).toHaveLength(3);
    expect(result).toMatchObject({ done: true, calls: 6 });

    const third = fakeModel();
    expect((await run(third.model)).result.done).toBe(true);
    expect(third.prompts).toHaveLength(0);
  });

  it("never saves a reply that fails its check, but counts the call", async () => {
    const bad = fakeModel((n) => (n === 2 ? JSON.stringify(judged(11, 1, 1, 1)) : undefined));
    expect((await run(bad.model)).result).toEqual({ done: false, reason: "failed replies", missing: 1 });
    expect((await run(fakeModel().model)).result).toMatchObject({ done: true, calls: 7 });
  });

  it("fails after several failures in a row", async () => {
    const broken = fakeModel(() => "sorry");
    await expect(run(broken.model)).rejects.toThrow("not valid JSON");
    expect(broken.prompts).toHaveLength(3);
  });

  it("judges stored papers with the trial prompt only, keeping their stored scores", async () => {
    const items = set.map((p) => item(p.id, "cs.CR", judged(1, 1, 1, 1)));
    const { model, prompts } = fakeModel();
    const result = await runSampleTrial({ model, items, replies: savedReplies(join(dir, "replies.json"), "m"), log: () => {} });
    expect(prompts).toEqual(items.map((i) => buildFinerPrompt(i.paper)));
    expect(result).toMatchObject({ done: true, calls: 3 });
    expect(result.done && result.papers[0]).toMatchObject({ item: { judged: { opportunity: 1 } }, finer: { opportunity: 9 } });
  });

  it("asks again when the model changes", async () => {
    await run(fakeModel().model);
    const other = fakeModel();
    await run(other.model, "another model");
    expect(other.prompts).toHaveLength(6);
  });
});

const item = (id: string, category: string, scores: Judged): Item => ({
  paper: { id, title: `T ${id}`, authors: [], abstract: `About ${id}`, categories: [category], publishedAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", absUrl: "", pdfUrl: null },
  judged: scores,
  citationCount: null,
  repos: [],
});

describe("sample of stored papers", () => {
  const store = [
    ...Array.from({ length: 30 }, (_, n) => item(`sec${n}`, "cs.CR", judged(1, 1, 1, 1))),
    ...Array.from({ length: 30 }, (_, n) => item(`fin${n}`, "q-fin.TR", judged(1, 1, 1, 1))),
    item("off-topic", "astro-ph", judged(1, 1, 1, 1)),
  ];

  it("gives the same papers every time, whatever order the store lists them in", () => {
    const first = sampleItems(store, new Set(), 10).map((i) => i.paper.id);
    expect(sampleItems([...store].reverse(), new Set(), 10).map((i) => i.paper.id)).toEqual(first);
    expect(first).not.toEqual(store.slice(0, 10).map((i) => i.paper.id)); // shuffled, not the store's order
  });

  it("spreads across industries and leaves out the eval papers and other fields", () => {
    const ids = sampleItems(store, new Set(["sec0", "fin0"]), 10).map((i) => i.paper.id);
    expect(ids.filter((id) => id.startsWith("sec"))).toHaveLength(5);
    expect(ids).not.toContain("sec0");
    expect(ids).not.toContain("fin0");
    expect(sampleItems(store, new Set(), 100).map((i) => i.paper.id)).not.toContain("off-topic");
  });

  it("gives what there is when the store is short or empty", () => {
    expect(sampleItems(store.slice(0, 3), new Set(["sec1"]), 60)).toHaveLength(2);
    expect(sampleItems([], new Set(), 60)).toEqual([]);
  });

  // ten papers strong on opportunity, two strong on commercial
  const pool = [
    ...Array.from({ length: 10 }, (_, n) => item(`o${n}`, "cs.CR", judged(10, 1, 1, 1))),
    item("c1", "cs.CR", judged(1, 10, 1, 1)),
    item("c2", "cs.CR", judged(1, 10, 1, 1)),
  ];
  const at = (name: string) => TUNE_POINTS.findIndex((p) => p.name === name);

  it("counts the papers each point's top 10 shares with Official's", () => {
    const shared = sharedWithOfficial(pool);
    expect(shared).toHaveLength(8);
    expect(shared[at("Opportunity corner")]).toBe(10);
    expect(shared[at("Commercial corner")]).toBe(8);
  });

  it("reports both scales and names the points that change most and least", () => {
    const text = sampleReport(pool.map((i) => ({ item: i, finer: i.judged })), 12, { provider: "gemini", name: "m" });
    expect(text).toContain("| Commercial corner | 8 | 8 |");
    expect(text).toMatch(/Trial: .*Commercial corner.* changes the most \(8 shared\)/);
    expect(text).toContain("12 model calls");
  });
});
