import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { isQuotaError } from "@/jobs/judge-papers";
import { JUDGED_SCHEMA, judgePaper } from "./judge";
import { claudeAdapter, ModelSetupError, modelProvider } from "./model";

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
    const wrong = claudeAdapter({ client: fakeClient(async () => reply(JSON.stringify({ ...GOOD, commercial: 9 }))) });
    await expect(judgePaper(wrong, paper)).rejects.toThrow("commercial must be a whole number 1-5");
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
