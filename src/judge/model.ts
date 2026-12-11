import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import { JUDGE_CONFIG } from "@/config/industries";

/**
 * A JSON schema for a reply, kept to what every provider accepts: types, `enum`, `required` and
 * `additionalProperties: false`. Ranges and lengths are checked by the caller's parser instead.
 */
export type JsonSchema = Record<string, unknown>;

/** The only thing the rest of the code knows about the model provider. Tests mock it. */
export type ModelAdapter = {
  /**
   * Send a prompt; get back the model's reply, expected to be JSON text. A provider that can hold its
   * reply to `schema` does; the caller still checks the reply either way.
   */
  generateJson(prompt: string, schema?: JsonSchema): Promise<string>;
  /** Tokens spent so far, where the provider reports them (for measuring cost per paper). */
  usage?(): { inputTokens: number; outputTokens: number; calls: number };
};

export const MODEL_PROVIDERS = ["gemini", "claude"] as const;
export type ModelProvider = (typeof MODEL_PROVIDERS)[number];

/** The provider RADAR_MODEL_PROVIDER names; Gemini when it is unset or empty. */
export function modelProvider(env: Record<string, string | undefined> = process.env): ModelProvider {
  const name = (env.RADAR_MODEL_PROVIDER || "gemini").trim().toLowerCase();
  if (!(MODEL_PROVIDERS as readonly string[]).includes(name)) {
    throw new Error(`RADAR_MODEL_PROVIDER must be ${MODEL_PROVIDERS.join(" or ")}, not "${name.slice(0, 40)}"`);
  }
  return name as ModelProvider;
}

/** The adapter for the provider RADAR_MODEL_PROVIDER names. */
export function modelAdapter(env: Record<string, string | undefined> = process.env): ModelAdapter {
  return modelProvider(env) === "claude" ? claudeAdapter() : geminiAdapter();
}

/** A problem no retry or next paper will fix (no credential, no credit): the run should stop and say so. */
export class ModelSetupError extends Error {}

/** What to do when the chosen provider has no credential, for the reader at a terminal. */
export const MISSING_CREDENTIAL: Record<ModelProvider, string> = {
  gemini:
    "GEMINI_API_KEY is missing. Get a free key at https://aistudio.google.com/apikey, then add a line\n" +
    "  GEMINI_API_KEY=<your key>\nto .env.local in this folder (it is git-ignored).",
  claude:
    "No Claude credential found. Either sign in once with `ant auth login` (a Claude Console account,\n" +
    "separate from a claude.ai plan), or add a line\n  ANTHROPIC_API_KEY=<your key>\nto .env.local in this folder (it is git-ignored).",
};

type Options = { apiKey?: string; model?: string; sleep?: (ms: number) => Promise<void> };

const retryable = (e: unknown) => {
  const status = (e as { status?: number }).status;
  return status === 429 || (status !== undefined && status >= 500);
};

/** Gemini adapter. The key comes from GEMINI_API_KEY and is never logged or put in errors. */
export function geminiAdapter(opts: Options = {}): ModelAdapter {
  const apiKey = opts.apiKey ?? process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
  // `||`, not `??`: an empty GEMINI_MODEL= line (as in .env.example) means "use the default".
  const model = opts.model || process.env.GEMINI_MODEL || JUDGE_CONFIG.model;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
  let last = 0;
  return {
    async generateJson(prompt) {
      // stay under the free-tier request rate
      const wait = last + JUDGE_CONFIG.minRequestIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      for (let attempt = 0; ; attempt++) {
        try {
          const res = await ai.models.generateContent({
            model,
            contents: prompt,
            config: { responseMimeType: "application/json", temperature: 0 },
          });
          if (!res.text) throw new Error("Gemini returned no text");
          return res.text;
        } catch (e) {
          if (!retryable(e) || attempt >= JUDGE_CONFIG.maxRetries) {
            const status = (e as { status?: number }).status;
            throw new Error(`Gemini call failed${status ? ` (HTTP ${status})` : ""}: ${e instanceof Error ? e.message.slice(0, 300) : "error"}`);
          }
          await sleep(JUDGE_CONFIG.backoffBaseMs * 2 ** attempt);
        }
      }
    },
  };
}

type ClaudeOptions = { client?: Pick<Anthropic, "messages">; model?: string };

/**
 * Claude adapter. Credentials come from the SDK's own lookup (ANTHROPIC_API_KEY, or a profile from
 * `ant auth login`); they are never read, logged or put in errors here. The SDK retries 429 and 5xx.
 */
export function claudeAdapter(opts: ClaudeOptions = {}): ModelAdapter {
  // `||`, not `??`: an empty CLAUDE_MODEL= line means "use the default".
  const model = opts.model || process.env.CLAUDE_MODEL || JUDGE_CONFIG.claude.model;
  const client = opts.client ?? new Anthropic({ maxRetries: JUDGE_CONFIG.maxRetries });
  const spent = { inputTokens: 0, outputTokens: 0, calls: 0 };
  return {
    async generateJson(prompt, schema) {
      let res: Anthropic.Message;
      try {
        res = await client.messages.create({
          model,
          max_tokens: JUDGE_CONFIG.claude.maxTokens,
          output_config: { effort: JUDGE_CONFIG.claude.effort, ...(schema && { format: { type: "json_schema", schema } }) },
          messages: [{ role: "user", content: prompt }],
        });
      } catch (e) {
        if (e instanceof Anthropic.CredentialsError || e instanceof Anthropic.AuthenticationError) throw new ModelSetupError(MISSING_CREDENTIAL.claude);
        if (e instanceof Anthropic.PaymentRequiredError) throw new ModelSetupError("The Claude Console account has no credit left. Add credit in the Console's billing settings.");
        const status = e instanceof Anthropic.APIError ? e.status : undefined;
        throw new Error(`Claude call failed${status ? ` (HTTP ${status})` : ""}: ${e instanceof Error ? e.message.slice(0, 300) : "error"}`);
      }
      spent.inputTokens += res.usage.input_tokens;
      spent.outputTokens += res.usage.output_tokens;
      spent.calls += 1;
      if (res.stop_reason === "refusal") throw new Error("Claude declined to answer");
      if (res.stop_reason === "max_tokens" || res.stop_reason === "model_context_window_exceeded") {
        throw new Error("Claude's reply was cut off at the token limit");
      }
      const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      if (!text) throw new Error("Claude returned no text");
      return text;
    },
    usage: () => ({ ...spent }),
  };
}
