import { MISSING_CREDENTIAL, modelAdapter, ModelSetupError, modelProvider } from "@/judge/model";
import { createBreakdownMaker, type BreakdownMaker } from "@/learn/breakdown-maker";
import { explainPaper } from "@/learn/explain";
import { paperPdfs } from "@/pdf/paper-pdfs";
import { openStoreFromEnv } from "@/store";

/**
 * The site's one breakdown maker (ADR 0014). Kept on globalThis: Next may load this module once for the reader's page
 * and again for the status route, and both must see the same breakdowns being made.
 */
const KEY = Symbol.for("radar.breakdownMaker");
const shared = globalThis as typeof globalThis & { [KEY]?: BreakdownMaker };

export const breakdownMaker: BreakdownMaker = (shared[KEY] ??= createBreakdownMaker({
  explain: async (paper) => {
    // before the PDF is fetched: with no key there is nothing to make it with
    if (modelProvider() === "gemini" && !process.env.GEMINI_API_KEY) throw new ModelSetupError(MISSING_CREDENTIAL.gemini);
    const model = modelAdapter();
    const store = openStoreFromEnv();
    try {
      await store.migrate();
      // no time limit: nobody waits on this call, the reader asks how it stands
      return await explainPaper({ model, store, pdfs: paperPdfs }, paper);
    } finally {
      await store.close();
    }
  },
  onError: (paperId, e) => console.warn(`Couldn't make the breakdown of ${paperId}: ${e instanceof Error ? e.message.slice(0, 300) : String(e)}`),
}));
