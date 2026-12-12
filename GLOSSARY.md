# Glossary

Radar's words. Use them exactly in code, issues and PRs. Add a term when a new
idea needs a name; change one only in a PR that renames it everywhere.

| Term | Meaning |
|---|---|
| **source** | An external service Radar reads from: arXiv (papers), OpenAlex or Semantic Scholar (citations), GitHub (linked code). Each has one adapter in `src/sources/`. |
| **paper** | One research paper as fetched from a source and normalised: id, title, authors, abstract, categories, dates, links. Stored once, de-duplicated across sources. |
| **item** | A paper as it appears in a briefing: the paper plus its scores, reasons and enrichment (citations, linked code). |
| **industry** | A user-facing area of interest (for example "developer tools" or "fintech"), mapped to arXiv categories. Users pick industries; each briefing is per industry. |
| **briefing** | The weekly ranked list of items for one industry (top 10), with reasons. Shown on the site and sent as the Monday email. |
| **candidate** | One of the 30 items frozen with a briefing: the official top 10 plus the next 20 by default weights. A reader's own score weights pick their top 10 from the candidates (ADR 0004). |
| **top list** | An industry's most relevant items of everything stored, ranked live rather than frozen: the official top 10, optionally only papers published in the past week or month, plus candidates from across the mix pad. The industry page shows it; the weekly briefings stay as the record of what each Monday email sent. |
| **personal ranking** | A reader's own order, from their **taste**: papers they gave a thumbs-up or saved lift similar papers (by word overlap), thumbs-down ones push similar papers down. Used in their Monday email and on the top list as "Ranked for you" (ADR 0006). |
| **saved status** | Where a saved paper stands for the reader: exploring (the default), building, or dropped. The Saved page groups by it. A dropped paper stays saved with its note but no longer counts toward the reader's **taste**; a thumbs-up still does. |
| **visit** | One sitting with an industry's **top list**: page views less than 30 minutes apart. An item is **new** when it was judged after the reader's previous visit ended; a first visit marks nothing new. Kept per reader and industry: per browser or signed-in reader in hosted mode; in personal mode every device is the same reader (#94). |
| **Today** | The home page (`/`) in personal mode: the items judged since the reader's previous **visit** to Today, from every industry, best first, at most 10, ending with "You're caught up". A first visit shows the best of the past 7 days. Kept per reader; in personal mode every device is the same reader (#94) (ADR 0007). |
| **hidden item** | A paper the reader marked Not for me: a thumbs-down plus left out of Today and Explore. Kept per reader; in personal mode every device is the same reader (#94); still found by **search**. Undo restores it (ADR 0007). |
| **overall score** | The one five-dot score on a list row: the item's combined score under the reader's current weights, scaled to 1-5 against the range of those weights, so dots and order agree. The four separate **scores** show on the paper page. |
| **search** | Looking up words across every stored, judged **item** in every industry, by title and abstract. Every query word must start a word of the paper; title hits count double. Equal matches follow the reader's ranking, **personal ranking** included. The hosted site has `/search`; in personal mode search lives on Explore (`/explore?q=`), within Explore's industry and time filters, and the header's box searches all time (ADR 0007). |
| **mix** | A reader's point on the mix pad (x, y from 0 to 100) that sets all four ranking weights at once: corners stand for opportunity, commercial potential, ease of building and low barriers, and points between blend them. The official point gives the default weights. In hosted mode, kept in the URL (`?mix=`) and the browser. In personal mode, kept on the server for the reader, so every device ranks the same; a `?mix=` link becomes the stored mix (#94). Lives in `src/rank/mix.ts`. |
| **mix map** | The mix pad drawn as territories: each shaded region is where one paper ranks first. Lives in `src/rank/mix-map.ts`. |
| **judge** | The LLM step that scores a paper and writes its reasons. Lives in `src/judge/`; its output is always schema-validated. Gemini by default; `RADAR_MODEL_PROVIDER=claude` uses Claude Haiku. |
| **score** | A number the judge gives a paper on one axis: newly possible (opportunity), commercial potential, build difficulty. Ranking combines scores with feedback. |
| **reason** | The judge's short stated justification for a score, shown to the user next to the item. |
| **reading path** | A "get up to speed" sequence built from an item's citation graph: ordered papers, each with a summary and check questions. Lives in `src/learn/`. Learn now lives on the paper page (ADR 0007). |
| **barriers** | What stands outside a builder's control for a paper, 1-5: regulation, data access, hardware. Rated and scored separately from opportunity and difficulty. |
| **rubric** | `src/judge/prompts/rubric.md`: the owner's rating rules in words (what marks a paper up or down). The judge prompt loads it. |
| **seed paper** | A high-opportunity paper the owner adds by hand to `evals/seeds.csv`, with its own text and rating, so the eval set has strong positives. |
| **eval set** | The papers the owner rated by hand (opportunity, difficulty and barriers 1-5, one-line why): rated rows of `evals/ratings.csv` plus seed papers. The judge is measured against it. |
| **eval gate** | The `eval` CI job: on PRs that change `src/judge/` or `evals/`, scores the judge on the PR and on main against the eval set, several runs each, and fails if the PR's mean Spearman correlation with the owner's opportunity scores drops by more than the threshold, which comes from the run-to-run spread. |
