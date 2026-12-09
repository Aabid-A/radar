import Link from "next/link";
import { LEARN_CONFIG } from "@/config/industries";
import { openStoreFromEnv } from "@/store";
import type { Paper } from "@/sources/arxiv/types";

export const dynamic = "force-dynamic";

export default async function LearnIndex() {
  const store = openStoreFromEnv();
  try {
    await store.migrate();
    // only papers with citation data can get a reading path
    const papers: Paper[] = [];
    for (const p of await store.listPapers()) {
      if (papers.length >= LEARN_CONFIG.indexSize) break;
      if ((await store.getEnrichment(p.id))?.citations) papers.push(p);
    }
    return (
      <main>
        <h1>Get up to speed</h1>
        <p>Pick an item to read the papers it builds on, foundations first.</p>
        {papers.length === 0 ? (
          <p>No papers with citation data yet. They appear after the daily import and enrichment runs.</p>
        ) : (
          <ul>
            {papers.map((p) => (
              <li key={p.id}>
                <Link href={`/learn/${encodeURIComponent(p.id)}`}>{p.title}</Link>
              </li>
            ))}
          </ul>
        )}
      </main>
    );
  } finally {
    await store.close();
  }
}
