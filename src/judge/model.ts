import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenAI } from "@google/genai";
import { EMBED_CONFIG, JUDGE_CONFIG } from "@/config/industries";
import { withTimeLimit } from "@/sources/time-limit";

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

/** Most time one model call may take, waits and retries included. Unset for judging: no limit. */
type CallLimit = { maxCallMs?: number };

/** The adapter for the provider RADAR_MODEL_PROVIDER names. */
export function modelAdapter(env: Record<string, string | undefined> = process.env, limit: CallLimit = {}): ModelAdapter {
  return modelProvider(env) === "claude" ? claudeAdapter(limit) : geminiAdapter(limit);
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

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

type Options = CallLimit & { apiKey?: string; model?: string; sleep?: (ms: number) => Promise<void> };

const retryable = (e: unknown) => {
  const status = (e as { status?: number }).status;
  return status === 429 || (status !== undefined && status >= 500);
};

/** Asks until there is an answer, the retries run out, or the next wait doesn't fit in `maxMs`. */
function askWithRetries<T>(
  ask: (signal?: AbortSignal) => Promise<T>,
  opts: { maxMs?: number; sleep: (ms: number) => Promise<void>; backoff: (e: unknown, attempt: number) => number },
): Promise<T> {
  return withTimeLimit(opts.maxMs, async ({ signal, fits }) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await ask(signal);
      } catch (e) {
        const wait = opts.backoff(e, attempt);
        if (!retryable(e) || attempt >= JUDGE_CONFIG.maxRetries || !fits(wait)) throw e;
        await opts.sleep(wait);
      }
    }
  });
}

/** Gemini adapter. The key comes from GEMINI_API_KEY and is never logged or put in errors. */
export function geminiAdapter(opts: Options = {}): ModelAdapter {
  const apiKey = opts.apiKey ?? process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
  // `||`, not `??`: an empty GEMINI_MODEL= line (as in .env.example) means "use the default".
  const model = opts.model || process.env.GEMINI_MODEL || JUDGE_CONFIG.model;
  const sleep = opts.sleep ?? pause;
  const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
  let last = 0;
  return {
    async generateJson(prompt) {
      // stay under the free-tier request rate
      const wait = last + JUDGE_CONFIG.minRequestIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      const ask = async (abortSignal?: AbortSignal) => {
        const res = await ai.models.generateContent({
          model,
          contents: prompt,
          config: { responseMimeType: "application/json", temperature: 0, abortSignal },
        });
        if (!res.text) throw new Error("Gemini returned no text");
        return res.text;
      };
      try {
        return await askWithRetries(ask, { maxMs: opts.maxCallMs, sleep, backoff: geminiBackoff });
      } catch (e) {
        throw geminiFailure(e);
      }
    },
  };
}

const geminiBackoff = (_e: unknown, attempt: number) => JUDGE_CONFIG.backoffBaseMs * 2 ** attempt;

/** The adapter gives up on a 429 only after its retries, so this means the daily quota is spent. */
export const isQuotaError = (e: unknown): boolean => e instanceof Error && e.message.includes("(HTTP 429)");

/** A Gemini error as one short message with its HTTP status, so `isQuotaError` can spot a spent quota. */
function geminiFailure(e: unknown): Error {
  const status = (e as { status?: number }).status;
  return new Error(`Gemini call failed${status ? ` (HTTP ${status})` : ""}: ${e instanceof Error ? e.message.slice(0, 300) : "error"}`);
}

/** The text a paper's meaning vector is made from. */
export type EmbedDocument = { title: string; text: string };

/**
 * Makes meaning vectors (ADR 0011). Embedding is Gemini only, whatever RADAR_MODEL_PROVIDER says:
 * Claude has no embedding API. Tests mock it.
 */
export type EmbeddingAdapter = {
  /**
   * Names the space the vectors live in, model and size (for example "gemini-embedding-2@768").
   * Stored with each vector; vectors with different labels are never compared.
   */
  model: string;
  /** One vector of unit length per document, in the same order. */
  embedDocuments(docs: EmbedDocument[]): Promise<number[][]>;
  /**
   * One vector of unit length for what a reader typed into search, comparable with the documents' vectors.
   * A reader is waiting, so it gives up after EMBED_CONFIG.queryTimeoutMs, retries included.
   */
  embedQuery(text: string): Promise<number[]>;
};

/** The embedding adapter, or undefined when there is no GEMINI_API_KEY to make vectors with. */
export function embeddingAdapter(env: Record<string, string | undefined> = process.env): EmbeddingAdapter | undefined {
  return env.GEMINI_API_KEY ? geminiEmbedder({ apiKey: env.GEMINI_API_KEY }) : undefined;
}

type EmbedOptions = {
  apiKey?: string;
  model?: string;
  dimensions?: number;
  sleep?: (ms: number) => Promise<void>;
  /** A stand-in for the SDK's client, for tests. */
  client?: Pick<GoogleGenAI, "models">;
};

/** Scales a vector to length 1, so comparing two is a dot product. */
export function unitLength(v: number[]): number[] {
  const length = Math.hypot(...v);
  if (!(length > 0)) throw new Error("Gemini returned an empty vector");
  return v.map((x) => x / length);
}

/**
 * Gemini embedding adapter. The key comes from GEMINI_API_KEY and is never logged or put in errors.
 * Each document goes in its own entry of one call, so each gets its own vector. Gemini 2's own
 * prefixes tell the two kinds apart (ADR 0011): `title: ... | text: ...` for a paper to be found,
 * `task: search result | query: ...` for what a reader searched for.
 */
export function geminiEmbedder(opts: EmbedOptions = {}): EmbeddingAdapter {
  const model = opts.model || EMBED_CONFIG.model;
  const dimensions = opts.dimensions ?? EMBED_CONFIG.dimensions;
  const sleep = opts.sleep ?? pause;
  let client = opts.client;
  if (!client) {
    const apiKey = opts.apiKey ?? process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
    client = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
  }
  const ai = client;
  let last = 0;
  /** One call with one entry per text; checks the reply like any model output and returns unit-length vectors. */
  async function embed(texts: string[], maxMs?: number): Promise<number[][]> {
    const wait = last + EMBED_CONFIG.minRequestIntervalMs - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const contents = texts.map((text) => ({ role: "user", parts: [{ text }] }));
    let res: Awaited<ReturnType<GoogleGenAI["models"]["embedContent"]>>;
    try {
      res = await askWithRetries(
        (abortSignal) => ai.models.embedContent({ model, contents, config: { outputDimensionality: dimensions, abortSignal } }),
        { maxMs, sleep, backoff: geminiBackoff },
      );
    } catch (e) {
      throw geminiFailure(e);
    }
    // One vector per text, of the asked size, all numbers.
    const vectors = (res.embeddings ?? []).map((e) => e.values ?? []);
    if (vectors.length !== texts.length) throw new Error(`Gemini returned ${vectors.length} vectors for ${texts.length} texts`);
    for (const v of vectors) {
      if (v.length !== dimensions || !v.every(Number.isFinite)) throw new Error(`Gemini returned a vector that isn't ${dimensions} numbers`);
    }
    return vectors.map(unitLength);
  }
  return {
    model: `${model}@${dimensions}`,
    async embedDocuments(docs) {
      if (docs.length === 0) return [];
      return embed(docs.map((d) => `title: ${d.title.trim() || "none"} | text: ${d.text}`));
    },
    async embedQuery(text) {
      const query = text.trim().slice(0, EMBED_CONFIG.maxQueryChars);
      if (!query) throw new Error("Nothing to search for");
      const [vector] = await embed([`task: search result | query: ${query}`], EMBED_CONFIG.queryTimeoutMs);
      return vector!;
    },
  };
}

/** The wait before the next try: what Retry-After says, or the Claude SDK's own back-off (0.5 s, doubling). */
function claudeBackoff(e: unknown, attempt: number): number {
  const seconds = Number(e instanceof Anthropic.APIError ? e.headers?.get("retry-after") : undefined);
  return seconds > 0 ? seconds * 1000 : 500 * 2 ** attempt;
}

type ClaudeOptions = CallLimit & { client?: Pick<Anthropic, "messages">; model?: string };

/**
 * Claude adapter. Credentials come from the SDK's own lookup (ANTHROPIC_API_KEY, or a profile from
 * `ant auth login`); they are never read, logged or put in errors here. The SDK retries 429 and 5xx,
 * except under a time limit: it would sleep through a long Retry-After, so the retries happen here.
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
        const request: Anthropic.MessageCreateParamsNonStreaming = {
          model,
          max_tokens: JUDGE_CONFIG.claude.maxTokens,
          output_config: { effort: JUDGE_CONFIG.claude.effort, ...(schema && { format: { type: "json_schema", schema } }) },
          messages: [{ role: "user", content: prompt }],
        };
        res =
          opts.maxCallMs === undefined
            ? await client.messages.create(request)
            : await askWithRetries((signal) => client.messages.create(request, { signal, maxRetries: 0 }), {
                maxMs: opts.maxCallMs,
                sleep: pause,
                backoff: claudeBackoff,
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
