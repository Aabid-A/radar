import { ENRICH_CONFIG, categoriesFor } from "@/config/industries";
import { findRepos, type GithubClient, type LinkedRepo } from "@/sources/github/client";
import type { OpenAlexClient } from "@/sources/openalex/client";
import type { Store } from "@/store";

export type EnrichSummary = { enriched: number; notFound: number; retried: number };

/** Add citations and linked GitHub code to stored papers that lack them. A paper OpenAlex doesn't know is kept and retried next run. */
export async function enrichPapers(deps: {
  openAlex: OpenAlexClient;
  github: GithubClient;
  store: Store;
  limit?: number;
  log?: (line: string) => void;
}): Promise<EnrichSummary> {
  const log = deps.log ?? (() => {});
  await deps.store.migrate();
  const summary: EnrichSummary = { enriched: 0, notFound: 0, retried: 0 };
  // Only papers in today's industries: ones stored for a dropped industry would only use up API calls.
  for (const paper of await deps.store.listPapersToEnrich(deps.limit ?? ENRICH_CONFIG.maxPapersPerRun, categoriesFor())) {
    const before = await deps.store.getEnrichment(paper.id);
    const citations = (await deps.openAlex.fetchCitations(paper.id)) ?? null;
    const repos: LinkedRepo[] = [];
    for (const name of findRepos(paper.abstract)) {
      const repo = await deps.github.fetchRepo(name);
      if (repo) repos.push(repo);
    }
    await deps.store.saveEnrichment(paper.id, { citations, repos });
    if (before) summary.retried++;
    if (citations) summary.enriched++;
    else summary.notFound++;
    log(`${paper.id}: ${citations ? `${citations.citationCount} citations` : "not found"}, ${repos.length} repos`);
  }
  log(`${summary.enriched} enriched, ${summary.notFound} not found, ${summary.retried} retried`);
  return summary;
}
