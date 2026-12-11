import { GoogleGenAI } from "@google/genai";
import { JUDGE_CONFIG } from "@/config/industries";

/** The only thing the rest of the code knows about the model provider. Tests mock it. */
export type ModelAdapter = {
  /** Send a prompt; get back the model's reply, expected to be JSON text. */
  generateJson(prompt: string): Promise<string>;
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
