import { ENRICH_CONFIG } from "@/config/industries";
import { createPoliteFetcher, type PoliteFetchDeps } from "../polite-fetch";

const API = "https://api.github.com";
const USER_AGENT = "radar-paper-enrichment/0.1";

export type LinkedRepo = { fullName: string; stars: number; pushedAt: string };

export class GithubError extends Error {}

export type GithubDeps = Partial<Omit<PoliteFetchDeps, "userAgent" | "makeError">> & {
  /** Optional token for the higher rate limit. Read from the environment; never logged. */
  token?: string;
};

const REPO_URL = /github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]+)/gi;

/** GitHub repositories mentioned in text, as unique `owner/name` strings. */
export function findRepos(text: string): string[] {
  const found = new Map<string, string>();
  for (const m of text.matchAll(REPO_URL)) {
    const name = m[2]!.replace(/\.git$/i, "").replace(/[.]+$/, "");
    if (!name) continue;
    const full = `${m[1]}/${name}`;
    if (!found.has(full.toLowerCase())) found.set(full.toLowerCase(), full);
  }
  return [...found.values()];
}

export function createGithubClient({ token, ...deps }: GithubDeps = {}) {
  const getText = createPoliteFetcher({
    minRequestIntervalMs: ENRICH_CONFIG.githubIntervalMs,
    maxRetries: ENRICH_CONFIG.maxRetries,
    backoffBaseMs: ENRICH_CONFIG.backoffBaseMs,
    cacheTtlMs: ENRICH_CONFIG.cacheTtlMs,
    ...deps,
    headers: { Accept: "application/vnd.github+json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...deps.headers },
    userAgent: USER_AGENT,
    makeError: (m) => new GithubError(`GitHub ${m}`),
  });

  return {
    /** Stars and last push date of a repository, or `undefined` when it does not exist. */
    async fetchRepo(fullName: string): Promise<LinkedRepo | undefined> {
      const body = await getText(`${API}/repos/${fullName}`);
      if (body === undefined) return undefined;
      const repo = JSON.parse(body) as { full_name: string; stargazers_count: number; pushed_at: string };
      return { fullName: repo.full_name, stars: repo.stargazers_count, pushedAt: repo.pushed_at };
    },
  };
}

export type GithubClient = ReturnType<typeof createGithubClient>;
