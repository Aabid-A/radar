// Industry -> arXiv categories. Edit here to change what the daily import fetches.
// Software-first: fields a small team can enter without hardware, licences or long
// regulated sales (see docs/adr/0005-software-first-industries.md). Weekly volumes
// (Dec 2026) are in comments: the free Gemini tier judges about 1,400 papers a week.
export const INDUSTRIES = {
  // agents (~65/wk), search and recommendation (~110/wk), human-computer interaction (~150/wk)
  "ai-tools": ["cs.MA", "cs.IR", "cs.HC"],
  // software engineering (~160/wk), databases (~45/wk)
  "dev-tools": ["cs.SE", "cs.DB"],
  // cryptography and security (~320/wk)
  security: ["cs.CR"],
  // trading, computational finance, risk (~35/wk together)
  fintech: ["q-fin.TR", "q-fin.CP", "q-fin.RM"],
} as const satisfies Record<string, readonly string[]>;

export type Industry = keyof typeof INDUSTRIES;

/** How each industry is named on the site. */
export const INDUSTRY_LABELS: Record<Industry, string> = {
  "ai-tools": "AI tools",
  "dev-tools": "Developer tools",
  security: "Security",
  fintech: "Fintech",
};

/** Industries Radar no longer covers (ADR 0005), so readers who chose one can be told by name. */
export const RETIRED_INDUSTRY_LABELS: Readonly<Record<string, string>> = {
  robotics: "Robotics",
  healthcare: "Healthcare",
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
  /**
   * Gemini model: the cheapest tier, Flash-Lite (the "latest" alias follows Google's newest).
   * The GEMINI_MODEL environment variable overrides it. A change here should go through the
   * eval gate: see evals/README.md.
   */
  model: "gemini-flash-lite-latest",
  /** Papers judged per run. */
  maxPapersPerRun: 200,
  /**
   * Papers judged again per run on the judge's scale (ADR 0013), after new papers. 200 a day re-judges the ~400
   * papers scored 1-5 in about two days of the free Gemini quota; once none are left, it makes no calls.
   */
  maxRejudgePerRun: 200,
  /** Free-tier limits are low: back off on 429 and 5xx. */
  maxRetries: 5,
  backoffBaseMs: 15000,
  /** Gemini free tier allows about 10 requests per minute. */
  minRequestIntervalMs: 7000,
  /** Used when RADAR_MODEL_PROVIDER=claude. CLAUDE_MODEL overrides the model. */
  claude: {
    model: "claude-haiku-5-5",
    /** A scoring reply is short; this leaves room for the model's thinking too. */
    maxTokens: 8000,
    /** Haiku's default is medium. Low is cheaper; the eval decides whether it holds up (issue #76). */
    effort: "low",
  },
} as const;

/**
 * Meaning vectors (ADR 0011): Gemini only, whichever provider judges. A changed model or size gives
 * new vectors; old ones are never compared with new ones.
 */
export const EMBED_CONFIG = {
  /** Gemini embedding model. Changing it re-embeds every judged paper, one batch at a time. */
  model: "gemini-embedding-2",
  /** Numbers per vector. 768 is one of the sizes Google recommends, a quarter of the full 3072. */
  dimensions: 768,
  /** Papers given vectors per run: above the 402 judged now, so one run catches up. */
  maxPapersPerRun: 500,
  /** Papers per call. Small, in case Google counts each paper in a call as one request. */
  batchSize: 20,
  /** Gap between calls: 20 papers every 15 s stays under the free tier's 100 requests a minute even then. */
  minRequestIntervalMs: 15000,
  /** Most time a search waits for its query's vector, retries included, before it falls back to word search. */
  queryTimeoutMs: 3000,
  /** Longest search text embedded; the rest is cut. A search box line, not a document. */
  maxQueryChars: 500,
} as const;

export const SEARCH_CONFIG = {
  /**
   * Which papers a search by meaning keeps (ADR 0011). Closeness is the dot product of two unit-length meaning
   * vectors. Against a query, every paper here lands in a narrow band (about 0.58 to 0.83 on five real
   * searches), so no fixed line separates a topic from the rest: at 0.6, "making coding agents cheaper" kept
   * 344 of 400 papers. So a paper is kept when it is within `gap` of the best match among the papers searched,
   * and at least `floor`, which stops a search with no good match from keeping its weak best ones. On those
   * five searches this keeps about 10 papers for the coding one, 25 for "detecting deepfakes", 35 for
   * "privacy tools for hospitals" and 9 for "startup ideas in climate and energy". `npm run search:compare`
   * shows what each search keeps.
   */
  gap: 0.07,
  floor: 0.62,
} as const;

export const RANK_CONFIG = {
  /** Items in one weekly briefing. */
  briefingSize: 10,
  /** Items frozen with a briefing: the official top `briefingSize` plus the rest as candidates for readers' own weights. */
  candidatePoolSize: 30,
  /** Combined score = sum of weight x score, each score on 1-10 (src/rank/scale.ts). Opportunity leads; difficulty and barriers count against. */
  weights: { opportunity: 3, commercial: 2, difficulty: -1, barriers: -1 },
  /**
   * Added to the combined score for each net thumb (thumbs up minus thumbs down) an item has had from readers. 0 turns
   * feedback off. 1.125 is the 0.5 it was on the 1-5 scale, stretched to 1-10 (x 9/4), so a thumb weighs as much as before.
   */
  feedbackWeight: 1.125,
  /**
   * Personal ranking (ADR 0006): most points a paper gains (or loses) for being like one the
   * reader liked (or disliked). 13.5 is two steps on a 1-5 opportunity score (4.5 on 1-10), as it was before
   * scores went to 1-10. 0 turns it off.
   */
  personalWeight: 13.5,
  /** Word-overlap similarity (0..1) at or below which two papers count as unrelated. */
  similarityFloor: 0.1,
} as const;

export const LEARN_CONFIG = {
  /** Papers in one reading path. */
  maxPathPapers: 5,
  /** Check questions asked per step: the model must give between these two numbers. */
  minQuestions: 2,
  maxQuestions: 3,
  /** Cited papers looked up per request, from the citation graph. */
  maxCandidates: 25,
  /** Longest a page waits for OpenAlex, retries included, before it says there is no reading path right now. The update has no such limit. */
  maxOpenAlexWaitMs: 10_000,
  /** Longest a page waits for one model call, retries included. The gap kept between calls doesn't count. Judging has no such limit. */
  maxModelWaitMs: 20_000,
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
