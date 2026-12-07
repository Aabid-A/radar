import { IMPORT_CONFIG, categoriesFor, type Industry } from "@/config/industries";
import type { ArxivClient } from "@/sources/arxiv/client";
import type { Paper } from "@/sources/arxiv/types";
import type { Store } from "@/store";

export type ImportSummary = { fetched: number; added: number; skipped: number };

/** Fetch the newest papers for the industries' arXiv categories and store the ones not seen before. */
export async function importArxiv(
  deps: { client: ArxivClient; store: Store; log?: (line: string) => void },
  industries?: readonly Industry[],
): Promise<ImportSummary> {
  const log = deps.log ?? (() => {});
  const byId = new Map<string, Paper>();
  let fetched = 0;
  for (const category of categoriesFor(industries)) {
    const papers = await deps.client.fetchCategory(category, IMPORT_CONFIG.maxResultsPerCategory);
    log(`${category}: ${papers.length} fetched`);
    fetched += papers.length;
    for (const p of papers) if (!byId.has(p.id)) byId.set(p.id, p);
  }
  await deps.store.migrate();
  const { added } = await deps.store.savePapers([...byId.values()]);
  const summary = { fetched, added, skipped: fetched - added };
  log(`${summary.fetched} fetched, ${summary.added} new, ${summary.skipped} skipped as duplicates`);
  return summary;
}
