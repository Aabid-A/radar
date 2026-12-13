import { inspect } from "node:util";
import Anthropic from "@anthropic-ai/sdk";
import type { GoogleGenAI } from "@google/genai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EMBED_CONFIG } from "@/config/industries";
import { JUDGED_SCHEMA, judgePaper } from "./judge";
import { claudeAdapter, geminiAdapter, geminiEmbedder, isQuotaError, ModelSetupError, modelProvider } from "./model";

const GOOD = {
  opportunity: 4,
  opportunityReason: "New because of cheap inference.",
  commercial: 3,
  commercialReason: "Teams would pay a little.",
  difficulty: 2,
  difficultyReason: "A weekend MVP.",
  barriers: 2,
  barriersReason: "Open data.",
};

/** A Message as the SDK returns it; only the fields the adapter reads matter. */
const reply = (text: string, stop: Anthropic.StopReason = "end_turn") =>
  ({
    content: [{ type: "thinking", thinking: "", signature: "x" }, { type: "text", text }],
    stop_reason: stop,
    usage: { input_tokens: 900, output_tokens: 120 },
  }) as unknown as Anthropic.Message;

const fakeClient = (create: (...args: unknown[]) => Promise<Anthropic.Message>) =>
  ({ messages: { create: vi.fn(create) } }) as unknown as Pick<Anthropic, "messages"> & { messages: { create: ReturnType<typeof vi.fn> } };

const paper = { id: "p1", title: "Cheap agents", abstract: "We make agents cheap." };

describe("claudeAdapter", () => {
  it("sends the schema and effort, and returns the reply's text", async () => {
    const client = fakeClient(async () => reply(JSON.stringify(GOOD)));
    const model = claudeAdapter({ client, model: "claude-haiku-5-5" });
    expect(await judgePaper(model, paper)).toMatchObject({ opportunity: 4, barriers: 2 });
    const req = client.messages.create.mock.calls[0]![0] as Anthropic.MessageCreateParams;
    expect(req.model).toBe("claude-haiku-5-5");
    expect(req.output_config).toEqual({ effort: "low", format: { type: "json_schema", schema: JUDGED_SCHEMA } });
    expect(model.usage!()).toEqual({ inputTokens: 900, outputTokens: 120, calls: 1 });
  });

  it("passes invalid JSON on for the judge's own check to refuse", async () => {
    const model = claudeAdapter({ client: fakeClient(async () => reply("{not json")) });
    await expect(judgePaper(model, paper)).rejects.toThrow("judge output is not valid JSON");
    const wrong = claudeAdapter({ client: fakeClient(async () => reply(JSON.stringify({ ...GOOD, commercial: 11 }))) });
    await expect(judgePaper(wrong, paper)).rejects.toThrow("commercial must be a whole number 1-10");
  });

  it("fails on a refusal or a cut-off reply instead of reading it", async () => {
    await expect(claudeAdapter({ client: fakeClient(async () => reply("", "refusal")) }).generateJson("x")).rejects.toThrow("declined");
    await expect(claudeAdapter({ client: fakeClient(async () => reply('{"a":', "max_tokens")) }).generateJson("x")).rejects.toThrow("cut off");
  });

  it("reports a rate limit as a quota error, so the run stops cleanly", async () => {
    const limited = claudeAdapter({
      client: fakeClient(async () => {
        throw new Anthropic.RateLimitError(429, {}, "rate limited", new Headers());
      }),
    });
    const err = await limited.generateJson("x").catch((e: unknown) => e);
    expect(isQuotaError(err)).toBe(true);
  });

  it("says what to do when there is no credential, and never echoes one", async () => {
    const none = claudeAdapter({
      client: fakeClient(async () => {
        throw new Anthropic.CredentialsError("Could not resolve authentication method.");
      }),
    });
    const err = await none.generateJson("x").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ModelSetupError);
    expect((err as Error).message).toContain("ant auth login");
    const rejected = claudeAdapter({
      client: fakeClient(async () => {
        throw new Anthropic.AuthenticationError(401, {}, "invalid x-api-key sk-ant-secret", new Headers());
      }),
    });
    const err2 = await rejected.generateJson("x").catch((e: unknown) => e);
    expect(err2).toBeInstanceOf(ModelSetupError);
    expect((err2 as Error).message).not.toContain("sk-ant");
  });
});

describe("modelProvider", () => {
  it("defaults to Gemini and refuses unknown names", () => {
    expect(modelProvider({})).toBe("gemini");
    expect(modelProvider({ RADAR_MODEL_PROVIDER: "" })).toBe("gemini");
    expect(modelProvider({ RADAR_MODEL_PROVIDER: " Claude " })).toBe("claude");
    expect(() => modelProvider({ RADAR_MODEL_PROVIDER: "openai" })).toThrow("must be gemini or claude");
  });
});

const LIMIT = 20_000;

// Both real SDKs on a fake network and clock, so their own retries and timeouts count too.
describe.each([
  {
    provider: "gemini",
    answer: { candidates: [{ content: { role: "model", parts: [{ text: "{}" }] } }] },
    adapter: (maxCallMs?: number) => geminiAdapter({ apiKey: "test", maxCallMs }),
    firstWaitMs: 15_000,
  },
  {
    provider: "claude",
    answer: { content: [{ type: "text", text: "{}" }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } },
    adapter: (maxCallMs?: number) => claudeAdapter({ client: new Anthropic({ apiKey: "test", maxRetries: 5 }), maxCallMs }),
    firstWaitMs: 500,
  },
])("$provider's waits", ({ provider, answer, adapter, firstWaitMs }) => {
  const limited = (headers?: Record<string, string>) => Response.json({ error: { message: "quota" } }, { status: 429, headers });
  const neverAnswers = (_url: unknown, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)));
  /** Stands for a step that ignores the abort signal, such as a credential lookup. */
  const ignoresTheSignal = () => new Promise<Response>(() => {});

  /** How a call ended and after how long on the fake clock, within an hour. */
  async function outcome(maxCallMs: number | undefined, reply: (url: unknown, init?: RequestInit) => Promise<Response>) {
    const f = vi.fn(reply);
    vi.stubGlobal("fetch", f);
    const start = Date.now();
    let ended: { result: string; afterMs: number } | undefined;
    const end = (result: string) => void (ended = { result, afterMs: Date.now() - start });
    void adapter(maxCallMs).generateJson("x").then(end, (e: Error) => end(e.message));
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    return { ...(ended ?? { result: "still open", afterMs: Infinity }), calls: f.mock.calls.length };
  }

  beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }));
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("gives up within the limit on a 429 every time", async () => {
    const { result, afterMs } = await outcome(LIMIT, async () => limited());
    expect(result).toContain("HTTP 429");
    expect(afterMs).toBeLessThan(LIMIT);
  });

  it("retries a 429 when the wait fits", async () => {
    let calls = 0;
    const { result, afterMs } = await outcome(LIMIT, async () => (calls++ === 0 ? limited() : Response.json(answer)));
    expect(result).toBe("{}");
    expect(afterMs).toBe(firstWaitMs);
  });

  it.each([["never answers", neverAnswers], ["ignores the abort signal", ignoresTheSignal]])("ends a call that %s at the limit", async (_name, reply) => {
    expect(await outcome(LIMIT, reply)).toMatchObject({ result: expect.stringContaining("no full answer within 20000 ms"), afterMs: LIMIT });
  });

  it("keeps its waits and retries without a limit, as for judging", async () => {
    // Gemini backs off by itself; the Claude SDK follows Retry-After
    const { result, afterMs, calls } = await outcome(undefined, async () => limited({ "retry-after": "100" }));
    expect(result).toContain("HTTP 429");
    expect({ calls, afterMs }).toEqual({ calls: 6, afterMs: provider === "gemini" ? 465_000 : 500_000 });
  });

  if (provider === "gemini") {
    it("doesn't count the gap between calls towards the limit", async () => {
      vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json(answer)).mockImplementation(neverAnswers));
      const model = adapter(LIMIT);
      await model.generateJson("first");
      const start = Date.now();
      const second = model.generateJson("second").catch(() => Date.now() - start);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(await second).toBe(7000 + LIMIT);
    });
  } else {
    it("gives up at once when Retry-After is longer than the time left", async () => {
      expect(await outcome(LIMIT, async () => limited({ "retry-after": "765" }))).toMatchObject({ afterMs: 0, calls: 1 });
    });
  }
});

describe("geminiEmbedder", () => {
  type Call = { model: string; contents: { parts: { text: string }[] }[]; config: { outputDimensionality: number } };
  const fakeGemini = (embed: (call: Call) => Promise<unknown>) => {
    const embedContent = vi.fn(embed);
    return { client: { models: { embedContent } } as unknown as Pick<GoogleGenAI, "models">, embedContent };
  };
  const docs = [{ title: "Cheap agents", text: "We make agents cheap." }, { title: " ", text: "No title here." }];
  const noWait = async () => {};

  it("sends each paper as its own document, and scales every vector to length 1", async () => {
    const { client, embedContent } = fakeGemini(async () => ({ embeddings: [{ values: [3, 4] }, { values: [0, 2] }] }));
    const embedder = geminiEmbedder({ client, model: "gemini-embedding-2", dimensions: 2, sleep: noWait });
    expect(embedder.model).toBe("gemini-embedding-2@2");
    expect(await embedder.embedDocuments(docs)).toEqual([[0.6, 0.8], [0, 1]]);
    const call = embedContent.mock.calls[0]![0];
    expect(call.model).toBe("gemini-embedding-2");
    expect(call.config.outputDimensionality).toBe(2);
    expect(call.contents.map((c) => c.parts[0]!.text)).toEqual(["title: Cheap agents | text: We make agents cheap.", "title: none | text: No title here."]);
  });

  it.each([
    ["too few vectors", { embeddings: [{ values: [1, 0] }] }, "1 vectors for 2 texts"],
    ["the wrong size", { embeddings: [{ values: [1, 0, 0] }, { values: [1, 0] }] }, "isn't 2 numbers"],
    ["a vector of zeros", { embeddings: [{ values: [0, 0] }, { values: [1, 0] }] }, "empty vector"],
  ])("refuses a reply with %s", async (_name, reply, message) => {
    const { client } = fakeGemini(async () => reply);
    await expect(geminiEmbedder({ client, dimensions: 2, sleep: noWait }).embedDocuments(docs)).rejects.toThrow(message);
  });

  it("reports a spent quota as a quota error, without the key", async () => {
    const { client } = fakeGemini(async () => {
      throw Object.assign(new Error("Resource has been exhausted"), { status: 429 });
    });
    const e = await geminiEmbedder({ client, dimensions: 2, sleep: noWait }).embedDocuments(docs).catch((e: unknown) => e);
    expect(isQuotaError(e)).toBe(true);
  });

  it("embeds a search in Gemini 2's query form, as one entry", async () => {
    const { client, embedContent } = fakeGemini(async () => ({ embeddings: [{ values: [0, 3] }] }));
    expect(await geminiEmbedder({ client, dimensions: 2, sleep: noWait }).embedQuery("  privacy tools for hospitals ")).toEqual([0, 1]);
    expect(embedContent).toHaveBeenCalledTimes(1);
    expect(embedContent.mock.calls[0]![0].contents.map((c) => c.parts[0]!.text)).toEqual(["task: search result | query: privacy tools for hospitals"]);
  });

  it("gives up on a search that takes too long, instead of keeping the reader waiting", async () => {
    vi.useFakeTimers();
    try {
      const { client } = fakeGemini(() => new Promise(() => {}));
      const e = geminiEmbedder({ client, dimensions: 2, sleep: noWait }).embedQuery("agents").catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(EMBED_CONFIG.queryTimeoutMs);
      expect(String(await e)).toContain(`within ${EMBED_CONFIG.queryTimeoutMs} ms`);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports a spent quota on a search at once, without waiting to retry", async () => {
    const { client, embedContent } = fakeGemini(async () => {
      throw Object.assign(new Error("Resource has been exhausted"), { status: 429 });
    });
    const e = await geminiEmbedder({ client, dimensions: 2, sleep: noWait }).embedQuery("agents").catch((e: unknown) => e);
    expect(isQuotaError(e)).toBe(true);
    // the first wait (5 s) doesn't fit in the search's time limit
    expect(embedContent).toHaveBeenCalledTimes(1);
  });

  it("never puts the key in an error", async () => {
    const key = "AIza-secret-test-key";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ error: { code: 400, message: "bad request" } }), { status: 400 }));
    const e = await geminiEmbedder({ apiKey: key, dimensions: 2, sleep: noWait }).embedDocuments(docs).catch((e: unknown) => e);
    fetchMock.mockRestore();
    expect(String((e as Error).message)).toContain("(HTTP 400)");
    expect(inspect(e)).not.toContain(key);
  });
});
