import { LEARN_CONFIG } from "@/config/industries";
import { modelAdapter, type ModelAdapter } from "@/judge/model";
import { getReadingPath, ReadingPathError } from "@/learn/path";
import type { ReadingPath } from "@/learn/types";
import { createOpenAlexClient } from "@/sources/openalex/client";
import type { Store } from "@/store/types";

/** The model, made on its first call: a path already in the store needs no API key. */
function lazyModel(): ModelAdapter {
  let model: ModelAdapter | undefined;
  return { generateJson: (prompt, schema) => (model ??= modelAdapter(process.env, { maxCallMs: LEARN_CONFIG.maxModelWaitMs })).generateJson(prompt, schema) };
}

/** An item's reading path, or a message for the reader saying why there is none. Internal failures are logged, not shown. */
export async function loadReadingPath(store: Store, paperId: string): Promise<{ path: ReadingPath } | { message: string }> {
  try {
    // a reader is waiting, so OpenAlex and the model get far less time than in the update
    const openAlex = createOpenAlexClient({ maxTotalMs: LEARN_CONFIG.maxOpenAlexWaitMs });
    return { path: await getReadingPath({ store, openAlex, model: lazyModel(), paperId }) };
  } catch (e) {
    if (e instanceof ReadingPathError) return { message: e.message };
    console.error(e instanceof Error ? e.message : e);
    return { message: "The reading path isn't available right now. Try again later." };
  }
}
