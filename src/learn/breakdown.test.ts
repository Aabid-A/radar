import { describe, expect, it } from "vitest";
import { BREAKDOWN_CONFIG } from "./breakdown-config";
import { BreakdownRejected, buildBreakdownPrompt, makeBreakdown, pagesForPrompt, parseBreakdown, placeQuotes, quotesFound } from "./breakdown";
import { GOOD_ANSWER, PAGES, scriptedModel } from "./fixture";

const answer = (change: Record<string, unknown> = {}) => JSON.stringify({ ...GOOD_ANSWER, ...change });
const quota = new Error("Gemini call failed (HTTP 429): Resource has been exhausted");

describe("checking the model's answer against the schema", () => {
  it("takes a good answer, trimmed, keeping each step's and term's page and quote for the check", () => {
    const said = parseBreakdown(answer({ problem: "  Small models fail.  " }));
    expect(said.problem).toBe("Small models fail.");
    expect(said.steps).toHaveLength(3);
    expect(said.steps[0]).toEqual(GOOD_ANSWER.steps[0]);
    expect(said.keyTerms[0]).toEqual(GOOD_ANSWER.keyTerms[0]);
    expect(said.questions).toEqual(GOOD_ANSWER.questions);
  });

  it.each([
    ["not JSON", "{ problem: "],
    ["a list", "[]"],
    ["no key idea", answer({ keyIdea: undefined })],
    ["an empty result", answer({ results: "  " })],
    ["2 steps", answer({ steps: GOOD_ANSWER.steps.slice(0, 2) })],
    ["2 key terms", answer({ keyTerms: GOOD_ANSWER.keyTerms.slice(0, 2) })],
    ["2 questions", answer({ questions: GOOD_ANSWER.questions.slice(0, 2) })],
    ["a question with no answer", answer({ questions: [{ question: "Why?", answer: "" }, ...GOOD_ANSWER.questions.slice(1)] })],
    ["a step with no quote", answer({ steps: [{ ...GOOD_ANSWER.steps[0], quote: undefined }, ...GOOD_ANSWER.steps.slice(1)] })],
    ["a page that isn't a whole number", answer({ steps: [{ ...GOOD_ANSWER.steps[0], page: "2" }, ...GOOD_ANSWER.steps.slice(1)] })],
  ])("refuses an answer with %s", (_, reply) => {
    expect(() => parseBreakdown(reply)).toThrow(/breakdown output/);
  });

  it("takes a term explained in one sentence, or four: length is style, not shape", () => {
    for (const explanation of ["A checker.", "One. Two. Three. Four."]) {
      const said = parseBreakdown(answer({ keyTerms: [{ ...GOOD_ANSWER.keyTerms[0], explanation }, ...GOOD_ANSWER.keyTerms.slice(1)] }));
      expect(said.keyTerms[0]!.explanation).toBe(explanation);
    }
  });

  it("cuts a list longer than asked to its first items instead of refusing the answer", () => {
    const said = parseBreakdown(
      answer({
        steps: Array.from({ length: 9 }, (_, i) => ({ ...GOOD_ANSWER.steps[0], title: `S${i}` })),
        keyTerms: Array(8).fill(GOOD_ANSWER.keyTerms[0]),
        questions: [...GOOD_ANSWER.questions, { question: "Extra?", answer: "Yes." }],
      }),
    );
    expect(said.steps.map((s) => s.title)).toEqual(["S0", "S1", "S2", "S3", "S4", "S5", "S6"]);
    expect(said.keyTerms).toHaveLength(6);
    expect(said.questions).toEqual(GOOD_ANSWER.questions);
  });
});

describe("checking quotes against the PDF's pages", () => {
  const b = placeQuotes(parseBreakdown(answer()), PAGES);

  it("keeps a found quote, in the page's own words, across a line break", () => {
    expect(b.steps[0]!.place).toEqual({ page: 2, quote: "Our method first samples candidate plans from the base model." });
    expect(b.steps[1]!.place).toEqual({ page: 2, quote: "Each plan is then scored by a learned veri- fier that checks every step." });
    expect(b.keyTerms[0]!.place).toEqual({ page: 2, quote: "Figure 2: The verifier ranks plans by their expected success." });
  });

  it("drops a quote that isn't on its page, or is too short, and keeps the step or term", () => {
    expect(b.steps[2]).toEqual({ title: "Learn from results", explanation: "The winning plan becomes training data.", place: null });
    expect(b.keyTerms[1]!.place).toBeNull();
    expect(b.keyTerms[1]!.term).toBe("Base model");
  });

  it("drops a quote whose page the PDF doesn't have", () => {
    const off = placeQuotes(parseBreakdown(answer({ steps: GOOD_ANSWER.steps.map((s) => ({ ...s, page: 9 })) })), PAGES);
    expect(off.steps.map((s) => s.place)).toEqual([null, null, null]);
  });

  it("counts the quotes found", () => {
    expect(quotesFound(b)).toEqual({ found: 4, of: 6 });
  });
});

describe("making a breakdown", () => {
  it("asks once for a good answer", async () => {
    const model = scriptedModel(answer());
    expect((await makeBreakdown(model, "T", PAGES)).steps).toHaveLength(3);
    expect(model.calls()).toBe(1);
  });

  it("asks once more after a bad answer", async () => {
    const model = scriptedModel("nonsense", answer());
    expect((await makeBreakdown(model, "T", PAGES)).keyIdea).toBe(GOOD_ANSWER.keyIdea);
    expect(model.calls()).toBe(2);
  });

  it("gives up after two bad answers, asking no more", async () => {
    const model = scriptedModel("nonsense", answer({ questions: [] }), answer());
    await expect(makeBreakdown(model, "T", PAGES)).rejects.toThrow(BreakdownRejected);
    expect(model.calls()).toBe(2);
  });

  it("never asks again after a quota error", async () => {
    const model = scriptedModel(quota, answer());
    await expect(makeBreakdown(model, "T", PAGES)).rejects.toBe(quota);
    expect(model.calls()).toBe(1);
  });

  it("puts the title and each numbered page in the prompt", () => {
    const prompt = buildBreakdownPrompt("Teaching Small Models", PAGES);
    expect(prompt).toContain("Title: Teaching Small Models");
    expect(prompt).toContain("=== Page 1 ===\nTeaching Small Models to Plan");
    expect(prompt).toContain("=== Page 3 ===\nThe best plan");
    expect(prompt).toContain(`${BREAKDOWN_CONFIG.minSteps} to ${BREAKDOWN_CONFIG.maxSteps} steps`);
    expect(prompt).not.toMatch(/\{\{\w+\}\}/);
  });

  it("leaves out the pages past the text limit, whole", () => {
    const text = pagesForPrompt(["a".repeat(50), "b".repeat(50), "c".repeat(50)], 140);
    expect(text).toContain("=== Page 2 ===");
    expect(text).not.toContain("=== Page 3 ===");
    expect(pagesForPrompt(["x".repeat(500)], 100)).toHaveLength(100);
  });
});
