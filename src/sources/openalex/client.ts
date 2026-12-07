import { ENRICH_CONFIG } from "@/config/industries";
import { createPoliteFetcher, type PoliteFetchDeps } from "../polite-fetch";

const API = "https://api.openalex.org";
const USER_AGENT = "radar-paper-enrichment/0.1";

export type Citations = {
  citationCount: number;
  /** OpenAlex work ids of papers this paper cites. */
  cited: string[];
  /** OpenAlex work ids of papers citing this paper (capped). */
  citing: string[];
};

export class OpenAlexError extends Error {}

export type OpenAlexDeps = Partial<Omit<PoliteFetchDeps, "userAgent" | "makeError" | "headers">>;

const shortId = (url: string) => url.replace("https://openalex.org/", "");

export function createOpenAlexClient(deps: OpenAlexDeps = {}) {
  const getText = createPoliteFetcher({
    minRequestIntervalMs: ENRICH_CONFIG.openAlexIntervalMs,
    maxRetries: ENRICH_CONFIG.maxRetries,
    backoffBaseMs: ENRICH_CONFIG.backoffBaseMs,
    cacheTtlMs: ENRICH_CONFIG.cacheTtlMs,
    ...deps,
    userAgent: USER_AGENT,
    makeError: (m) => new OpenAlexError(`OpenAlex ${m}`),
  });

  return {
    /** Citation data for an arXiv paper, or `undefined` when OpenAlex does not know it. */
    async fetchCitations(arxivId: string): Promise<Citations | undefined> {
      const doi = encodeURIComponent(`https://doi.org/10.48550/arXiv.${arxivId}`);
      const body = await getText(`${API}/works/${doi}?select=id,cited_by_count,referenced_works`);
      if (body === undefined) return undefined;
      const work = JSON.parse(body) as { id: string; cited_by_count?: number; referenced_works?: string[] };
      const params = new URLSearchParams({
        filter: `cites:${shortId(work.id)}`,
        select: "id",
        "per-page": String(ENRICH_CONFIG.maxCitingPerPaper),
      });
      const citingBody = await getText(`${API}/works?${params}`);
      const citing = citingBody ? (JSON.parse(citingBody) as { results?: { id: string }[] }).results ?? [] : [];
      return {
        citationCount: work.cited_by_count ?? 0,
        cited: (work.referenced_works ?? []).map(shortId),
        citing: citing.map((w) => shortId(w.id)),
      };
    },
  };
}

export type OpenAlexClient = ReturnType<typeof createOpenAlexClient>;
