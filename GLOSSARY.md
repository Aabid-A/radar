# Glossary

Radar's words. Use them exactly in code, issues and PRs. Add a term when a new
idea needs a name; change one only in a PR that renames it everywhere.

| Term | Meaning |
|---|---|
| **source** | An external service Radar reads from: arXiv (papers), OpenAlex or Semantic Scholar (citations), GitHub (linked code). Each has one adapter in `src/sources/`. |
| **paper** | One research paper as fetched from a source and normalised: id, title, authors, abstract, categories, dates, links. Stored once, de-duplicated across sources. |
| **item** | A paper as it appears in a briefing: the paper plus its scores, reasons and enrichment (citations, linked code). |
| **industry** | A user-facing area of interest (for example "robotics" or "fintech"), mapped to arXiv categories and keywords. Users pick industries; each briefing is per industry. |
| **briefing** | The weekly ranked list of items for one industry (top 10), with reasons. Shown on the site and sent as the Monday email. |
| **judge** | The LLM step that scores a paper and writes its reasons. Lives in `src/judge/`; its output is always schema-validated. |
| **score** | A number the judge gives a paper on one axis: newly possible (opportunity), commercial potential, build difficulty. Ranking combines scores with feedback. |
| **reason** | The judge's short stated justification for a score, shown to the user next to the item. |
| **reading path** | A "get up to speed" sequence built from an item's citation graph: ordered papers, each with a summary and check questions. Lives in `src/learn/`. |
| **eval set** | The papers the owner rated by hand (opportunity 1-5, difficulty 1-5, one-line why), kept in `evals/`. The judge is measured against it. |
| **eval gate** | The `eval` CI job: on PRs that change `src/judge/` or `evals/`, scores the judge on the PR and on main against the eval set and fails if the PR's agreement drops by more than the threshold. |
