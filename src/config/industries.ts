// Industry -> arXiv categories. Edit here to change what the daily import fetches.
export const INDUSTRIES = {
  robotics: ["cs.RO", "eess.SY"],
  fintech: ["q-fin.TR", "q-fin.CP", "q-fin.RM"],
  healthcare: ["q-bio.QM", "cs.CY"],
  "ai-tools": ["cs.AI", "cs.CL", "cs.LG"],
} as const satisfies Record<string, readonly string[]>;

export type Industry = keyof typeof INDUSTRIES;

/** How each industry is named on the site. */
export const INDUSTRY_LABELS: Record<Industry, string> = {
  robotics: "Robotics",
  fintech: "Fintech",
  healthcare: "Healthcare",
  "ai-tools": "AI tools",
};

export const IMPORT_CONFIG = {
  /** Newest papers requested per category per run. */
  maxResultsPerCategory: 100,
  /** arXiv asks for at most one request every 3 seconds. */
  minRequestIntervalMs: 3000,
  maxRetries: 4,
  backoffBaseMs: 5000,
  cacheTtlMs: 6 * 60 * 60 * 1000,
} as const;

export function categoriesFor(industries: readonly Industry[] = Object.keys(INDUSTRIES) as Industry[]): string[] {
  return [...new Set(industries.flatMap((i) => INDUSTRIES[i]))];
}

export const ENRICH_CONFIG = {
  /** Papers enriched per run (new ones first, then earlier misses). */
  maxPapersPerRun: 200,
  /** Citing papers stored per paper. */
  maxCitingPerPaper: 25,
  /** OpenAlex allows 10 requests per second. */
  openAlexIntervalMs: 200,
  /** GitHub allows 60 unauthenticated requests per hour, 5000 with a token. */
  githubIntervalMs: 1000,
  maxRetries: 4,
  backoffBaseMs: 5000,
  cacheTtlMs: 24 * 60 * 60 * 1000,
} as const;

export const JUDGE_CONFIG = {
  /** Gemini model; the GEMINI_MODEL environment variable overrides it. */
  model: "gemini-flash-latest",
  /** Papers judged per run. */
  maxPapersPerRun: 200,
  /** Free-tier limits are low: back off on 429 and 5xx. */
  maxRetries: 5,
  backoffBaseMs: 15000,
  /** Gemini free tier allows about 10 requests per minute. */
  minRequestIntervalMs: 7000,
} as const;

export const RANK_CONFIG = {
  /** Items in one weekly briefing. */
  briefingSize: 10,
  /** Items frozen with a briefing: the official top `briefingSize` plus the rest as candidates for readers' own weights. */
  candidatePoolSize: 30,
  /** Combined score = sum of weight x score. Opportunity leads; difficulty and barriers count against. */
  weights: { opportunity: 3, commercial: 2, difficulty: -1, barriers: -1 },
  /** Added to the combined score for each net thumb (thumbs up minus thumbs down) an item has had from readers. 0 turns feedback off. */
  feedbackWeight: 0.5,
} as const;

export const LEARN_CONFIG = {
  /** Papers in one reading path. */
  maxPathPapers: 5,
  /** Check questions asked per step: the model must give between these two numbers. */
  minQuestions: 2,
  maxQuestions: 3,
  /** Cited papers looked up per request, from the citation graph. */
  maxCandidates: 25,
  /** Items listed on /learn: the newest papers that have citation data. */
  indexSize: 30,
} as const;

export const WAITLIST_CONFIG = {
  /** New waitlist addresses accepted per window across the whole site; more are asked to try later. */
  maxJoinsPerWindow: 30,
  windowMs: 10 * 60 * 1000,
  /** Join attempts per client per window. Attempts past this never count against the site-wide cap. */
  maxAttemptsPerClient: 10,
} as const;

export const AUTH_CONFIG = {
  /** A magic link works once, for this long. */
  loginLinkTtlMs: 15 * 60 * 1000,
  sessionTtlMs: 30 * 24 * 60 * 60 * 1000,
  sessionCookie: "radar_session",
  /** Browser id for feedback given before sign-in. */
  anonCookie: "radar_anon",
  /** Ties a sign-in link to the browser that asked for it, so only that browser's anonymous feedback moves. */
  loginBindCookie: "radar_login",
  /** Sign-in emails per address per link-lifetime window (fixed windows); more requests send nothing. */
  maxLinksPerEmail: 3,
  /** Sign-in requests per client per link-lifetime window. Attempts past this never count against an address's cap. */
  maxRequestsPerClient: 10,
} as const;
