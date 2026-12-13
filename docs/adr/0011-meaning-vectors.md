# 11. Meaning vectors from Gemini Embedding 2, stored with each judged paper

## Context

**Search** matches the words typed, so "privacy tools for hospitals" misses a
paper about de-identifying clinical records. The owner wants search by meaning
(#141). That needs a **meaning vector** for every judged paper, made once and
kept, because making one per search would cost a model call per paper (#140).
ADR 0006 already named Gemini embeddings as the later swap for word overlap.

## Decision

- **Model: `gemini-embedding-2`, at 768 numbers.** It is the model Google's
  embeddings page recommends, takes 8,192 tokens (an abstract always fits), and
  is free of charge on the standard tier, as is `gemini-embedding-001`. 768 is
  one of the three sizes Google recommends, a quarter of the full 3,072, and
  plenty to compare a few thousand abstracts. Both live in `EMBED_CONFIG`.
- **Gemini only, whichever provider judges.** Claude has no embedding API. With
  `RADAR_MODEL_PROVIDER=claude`, vectors still come from Gemini when
  `GEMINI_API_KEY` is set; without it the update's Embed line says it skipped
  and why. The call goes through the adapter in `src/judge/model.ts`
  (ADR 0003), which never logs, stores or reports the key.
- **What is embedded.** Title and abstract, in Gemini 2's document form
  `title: … | text: …`. Search queries (#141) must use its query form,
  `task: search result | query: …`. Each paper goes in its own entry of a
  call, 20 per call, so each gets its own vector.
- **How it is stored.** Table `paper_vectors`: one row per paper with the
  model label, the vector and when it was made. The label names model and size
  (`gemini-embedding-2@768`): vectors of two models, or two sizes, can't be
  compared. Every read asks for one label, so an old vector is never compared
  with a new one. A changed model or size makes the old vectors count as
  missing; the next runs replace them. The vector is base64 of 32-bit floats in
  a text column: the same in SQLite and Postgres, a quarter the size of JSON,
  and quick to read for every paper at once. Vectors are scaled to length 1,
  so comparing two is a dot product.
- **When.** The **update run** has an Embed step after judging, for papers
  judged and not yet embedded, up to 500 a run. `npm run embed:papers` does
  the same by hand, so the papers judged before this change get vectors in one
  go: 400 papers is 20 calls. A batch Gemini refuses is split in halves, and
  each half tried the same way (#157): one bad paper among 20 costs about 9
  more calls, not 20, and leaves out only itself. A spent quota ends the step normally, as with
  judging (ADR 0008); papers left without a vector don't make the run partial,
  because search finds them by words meanwhile.

## Search by meaning (#141)

- **One call per search.** The query goes to the same adapter in its query
  form, and must answer within `EMBED_CONFIG.queryTimeoutMs` (3 s), retries
  included: a reader is waiting. On a rate limit (HTTP 429), an error or the
  time limit, the search goes by words and says so in one line, in reader
  words. A 429 inside those few seconds may be a per-minute limit, and the
  adapter's message doesn't say which, so search never calls it the day's
  quota. No paper's vector is made at search time.
- **A query's vector is kept a while** (#157), in memory on the server: up to
  100 searches for 30 minutes, keyed by the trimmed text and the model label.
  "Show more" and a filter change reuse it instead of a new call. A failure is
  never kept, so the next search tries again.
- **A line relative to the best match.** Closeness is the dot product of the
  two vectors. A paper is kept when its closeness is within `SEARCH_CONFIG.gap`
  (0.07) of the best match among the papers searched, and at least
  `SEARCH_CONFIG.floor` (0.62). The rest go closest first, and the reader's
  ranking only breaks ties. A fixed line was tried first and failed: on five
  real searches over 400 papers, every paper's closeness sat between about
  0.58 and 0.83, and a line at 0.6 kept 344 papers for "making coding agents
  cheaper" and 388 for "detecting deepfakes". Under the gap and floor the
  same searches keep about 10 (coding agents), 25 (deepfakes), 35 ("privacy
  tools for hospitals") and 9 ("startup ideas in climate and energy"). The
  floor stops a search with no good match from keeping its weak best ones.
  The best match is taken within the filters, so the line moves with them.
  `npm run search:compare` prints real searches by words and by meaning, with
  each paper's closeness and how many the rule keeps, to tune both values.
- **Papers without a vector yet** are still found by words, after the meaning
  results, so a paper judged since the last Embed step isn't lost.
- **Personal mode only.** The hosted `/search` page keeps word search.

## Does embedding share the judge's daily limit?

Google's documentation doesn't say outright. The rate-limits page
(https://aistudio.google.com/docs/rate-limits, where ai.google.dev's page now
leads; checked 13 December 2026)
says limits are "applied per project, not per API key" and "vary depending on
the specific model being used", with a separate table per model, which points
to embedding having its own limits apart from `gemini-flash-lite-latest`. But
it lists no free-tier numbers for the embedding models, and doesn't say how a
call with many texts counts. The only numbers found are in a forum reply (not
marked as Google staff) for `gemini-embedding-001`: 100 requests a minute,
30,000 tokens a minute and 1,000 requests a day
(https://discuss.ai.google.dev/t/gemini-embedding-free-tier-documentation/112553).

So the design doesn't depend on the answer. Embedding runs after judging, so
if the limit is shared it can only use what judging left. Calls go every 15
seconds with 20 papers each, which stays under 100 requests a minute even if
Google counts each paper as a request. A spent quota stops the step cleanly.
The owner can settle the question on the AI Studio usage page after the first
real run.

## Rejected options

- **`gemini-embedding-001`.** Text only, 2,048 tokens, and vectors below full
  size must be scaled by hand. Its free-tier limits are the only ones known,
  but Google points new work to Gemini Embedding 2.
- **A vector database or Postgres's pgvector.** SQLite has neither, and a few
  thousand vectors compare in milliseconds in memory.
- **JSON text for the vector.** Simplest, but about 15 KB a paper against 4 KB,
  and slower to read for every paper at each search.
- **Keeping old models' vectors next to new ones.** Nothing would compare them,
  and a model change is rare.

## Consequences

- During a model change, search by meaning only sees the papers already
  re-embedded under the new label.
- Changing the task form (document or query prefix) also changes the vectors:
  do it together with a new label.
