import { describe, expect, it, vi } from "vitest";
import type { ModelAdapter } from "@/judge/model";
import { openSqlite } from "@/store/sqlite";
import { createStore } from "@/store";
import type { GraphPaper } from "@/sources/openalex/client";
import { abstractFromIndex } from "@/sources/openalex/client";
import { buildStepPrompt, getReadingPath, parseStep, ReadingPathError, selectPathPapers } from "./path";

const g = (id: string, year: number, citationCount: number): GraphPaper => ({ id, title: `T ${id}`, abstract: `A $& ${id}`, year, citationCount });
const good = { summary: "It did a thing.", questions: [{ question: "What?", answer: "A thing." }, { question: "Why?", answer: "Because." }] };

// fixture graph: W1 and W2 are old and heavily cited, W3 is new and cited, W4 and W5 are marginal
const graph = [g("W3", 2022, 300), g("W1", 2012, 5000), g("W4", 2020, 10), g("W2", 2015, 900), g("W5", 2021, 5)];

async function setup() {
  const store = createStore(openSqlite(":memory:"));
  await store.migrate();
  await store.savePapers([{ id: "2501.1", title: "Target", authors: [], abstract: "x", categories: [], publishedAt: "d", updatedAt: "d", absUrl: "u", pdfUrl: null }]);
  await store.saveEnrichment("2501.1", { citations: { citationCount: 1, cited: graph.map((p) => p.id), citing: [] }, repos: [] });
  const openAlex = { fetchWorks: vi.fn().mockResolvedValue(graph) };
  const model: ModelAdapter & { generateJson: ReturnType<typeof vi.fn> } = { generateJson: vi.fn().mockResolvedValue(JSON.stringify(good)) };
  return { store, openAlex, model };
}

describe("selectPathPapers", () => {
  it("takes the most cited, foundations (oldest) first", () => {
    expect(selectPathPapers(graph, 3).map((p) => p.id)).toEqual(["W1", "W2", "W3"]);
  });
  it("returns fewer when the graph is small and none for a cap of 0", () => {
    expect(selectPathPapers(graph.slice(0, 2), 5)).toHaveLength(2);
    expect(selectPathPapers(graph, 0)).toEqual([]);
  });
});

describe("parseStep", () => {
  it("accepts a valid step", () => expect(parseStep(JSON.stringify(good))).toEqual(good));
  it.each([
    ["not JSON", "oops"],
    ["no summary", JSON.stringify({ ...good, summary: " " })],
    ["one question", JSON.stringify({ ...good, questions: good.questions.slice(0, 1) })],
    ["four questions", JSON.stringify({ ...good, questions: [...good.questions, ...good.questions] })],
    ["an empty answer", JSON.stringify({ ...good, questions: [{ question: "q", answer: "" }, good.questions[0]] })],
  ])("rejects %s", (_n, reply) => expect(() => parseStep(reply)).toThrow("reading step output"));
});

it("fills the paper into the prompt", () => {
  const p = buildStepPrompt("Target", g("W1", 2012, 1));
  expect(p).toContain("A $& W1");
  expect(p).not.toContain("{{");
});

it("rebuilds an OpenAlex abstract in word order", () => {
  expect(abstractFromIndex({ world: [1], hello: [0] })).toBe("hello world");
  expect(abstractFromIndex(null)).toBe("");
});

describe("getReadingPath", () => {
  it("builds an ordered, validated path and caches it", async () => {
    const { store, openAlex, model } = await setup();
    const path = await getReadingPath({ store, openAlex, model, paperId: "2501.1", maxPapers: 3 });
    expect(path.map((s) => s.paperId)).toEqual(["W1", "W2", "W3"]);
    expect(path[0]).toMatchObject({ summary: good.summary, questions: good.questions });
    expect(model.generateJson).toHaveBeenCalledTimes(3);

    const again = await getReadingPath({ store, openAlex, model, paperId: "2501.1", maxPapers: 3 });
    expect(again).toEqual(path);
    expect(model.generateJson).toHaveBeenCalledTimes(3);
    expect(openAlex.fetchWorks).toHaveBeenCalledTimes(1);
  });

  it("stores nothing when the model's output is invalid", async () => {
    const { store, openAlex, model } = await setup();
    model.generateJson.mockResolvedValue("{}");
    await expect(getReadingPath({ store, openAlex, model, paperId: "2501.1" })).rejects.toThrow("reading step output");
    expect(await store.getReadingPath("2501.1")).toBeUndefined();
  });

  it("explains a paper with no citation data", async () => {
    const { store, openAlex, model } = await setup();
    await store.savePapers([{ id: "2501.2", title: "B", authors: [], abstract: "x", categories: [], publishedAt: "d", updatedAt: "d", absUrl: "u", pdfUrl: null }]);
    await expect(getReadingPath({ store, openAlex, model, paperId: "2501.2" })).rejects.toBeInstanceOf(ReadingPathError);
    expect(model.generateJson).not.toHaveBeenCalled();
  });

  it("keeps provider errors away from the reader", async () => {
    const { store, openAlex, model } = await setup();
    model.generateJson.mockRejectedValue(new Error('Gemini call failed (HTTP 429): {"error":"Quota exceeded for project 123"}'));
    const err = await getReadingPath({ store, openAlex, model, paperId: "2501.1" }).catch((e: unknown) => e);
    expect(err).not.toBeInstanceOf(ReadingPathError);
    expect((err as Error).message).toContain("HTTP 429");
  });
});

it("does not expand placeholders found in a title", () => {
  const p = buildStepPrompt("On {{abstract}} models", g("W1", 2012, 1));
  expect(p).toContain("On {{abstract}} models");
});
