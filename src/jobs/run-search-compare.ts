import { SEARCH_CONFIG } from "@/config/industries";
import { embeddingAdapter, MISSING_CREDENTIAL } from "@/judge/model";
import { loadLocalEnv } from "@/local/env";
import { searchBy } from "@/rank/meaning-search";
import { closeness, closenessCutoff, parseQuery, searchItems } from "@/rank/search";
import { openStoreFromEnv } from "@/store";

// `npm run search:compare -- "privacy tools for hospitals" "making coding agents cheaper"`: each search's top 10
// by words (before #141) and by meaning (after), over every judged paper, with each paper's closeness, so the
// gap and floor in SEARCH_CONFIG can be tuned on real searches. One embedding call per search; the key is read by
// the adapter, never logged. Ranks by the official weights, without anyone's thumbs or taste.
loadLocalEnv();
const queries = process.argv.slice(2);
const embedder = embeddingAdapter();
if (queries.length === 0) {
  console.error('Name the searches to compare: npm run search:compare -- "privacy tools for hospitals" "…"');
  process.exitCode = 1;
} else if (!embedder) {
  console.error(MISSING_CREDENTIAL.gemini);
  process.exitCode = 1;
} else {
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    const items = await store.listItems();
    const none = { liked: [], disliked: [] };
    const top = 10;
    console.log(`${items.length} judged papers; kept: within ${SEARCH_CONFIG.gap} of the best match and at least ${SEARCH_CONFIG.floor} (SEARCH_CONFIG)\n`);
    for (const q of queries) {
      const query = parseQuery(q);
      if (query.kind !== "ok") {
        console.log(`## “${q}”: too short to search\n`);
        continue;
      }
      const by = await searchBy(q, embedder, store, items.map((i) => i.paper.id));
      const words = searchItems(items, query, {}, none);
      console.log(`## “${q}”\n\nBefore, by words: ${words.total} found`);
      words.results.slice(0, top).forEach((i, n) => console.log(`${n + 1}. ${i.paper.title}`));
      if (by.by === "words") {
        console.log(`\nAfter: no meaning search (${by.because})\n`);
        continue;
      }
      const { meaning } = by;
      const close = (id: string) => {
        const v = meaning.vectors.get(id);
        return v ? closeness(meaning.query, v) : undefined;
      };
      const all = items.map((i) => close(i.paper.id)).filter((c): c is number => c !== undefined).sort((a, b) => b - a);
      const at = (rank: number) => (all[rank - 1] ?? NaN).toFixed(3);
      const found = searchItems(items, query, {}, none, meaning);
      const cutoff = closenessCutoff(all, meaning);
      const kept = all.filter((c) => c >= cutoff).length;
      console.log(`\nAfter, by meaning: keeps ${kept} of ${all.length} (closeness ${cutoff.toFixed(3)} or more); ${found.total} found with papers matched by words`);
      console.log(`Closeness at rank 1 ${at(1)}, 10 ${at(10)}, 25 ${at(25)}, 50 ${at(50)}, 100 ${at(100)}`);
      found.results.slice(0, top).forEach((i, n) => {
        const c = close(i.paper.id);
        console.log(`${n + 1}. ${c === undefined ? "words" : c.toFixed(3)}  ${i.paper.title}`);
      });
      // the first few just under the line, to judge whether it should move
      const below = items
        .map((i) => ({ title: i.paper.title, c: close(i.paper.id) }))
        .filter((x): x is { title: string; c: number } => x.c !== undefined && x.c < cutoff)
        .sort((a, b) => b.c - a.c)
        .slice(0, 3);
      console.log(`Just below the line:`);
      below.forEach((x) => console.log(`   ${x.c.toFixed(3)}  ${x.title}`));
      console.log("");
    }
  } finally {
    await store.close();
  }
}
