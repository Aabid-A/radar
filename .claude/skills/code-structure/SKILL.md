---
name: code-structure
description: Use while building a feature, when deciding where logic belongs, when two flows duplicate the same operation, or before adding a new helper. Encodes this project's architecture so generated code is easy to review.
---

# Code Structure

Radar's architecture. The repo's existing code wins over this file when they
disagree; then fix this file in the same PR.

## Where things go

```
src/sources/  one adapter per source (arxiv, openalex, github); fetch and normalise only
src/store/    database schema and queries
src/judge/    LLM scoring: prompts, output validation, reasons; no fetching
src/rank/     combine scores and feedback into each week's briefing
src/learn/    reading paths from the citation graph, summaries, check questions
src/app/      Next.js pages and routes; no business logic
evals/        the hand-rated eval set, its config, and the script that scores the judge
```

Tests sit next to the code they test (`foo.ts`, `foo.test.ts`).

Data flows one way: `sources` fetch and normalise, `store` keeps it, `judge`
scores, `rank` builds the briefing, `app` shows it. A module only imports from
modules before it in that line (plus `store`); `learn` reads from `store` and
may call `judge`'s validated LLM helpers.

## Rules

1. **Search before writing.** Grep for an existing function that does the job.
   Extend or reuse it. Agents duplicate code by default; don't.
2. **Every LLM output is validated against a schema** before anything uses or
   stores it. Invalid output is an error you handle, never a value you pass on.
   **All model calls go through one adapter module in `src/judge/`** (Gemini
   today, see `docs/adr/0003-gemini.md`); nothing else imports the SDK.
3. **Prompts live in files, not inline strings** (for example
   `src/judge/prompts/score.md`), loaded by the code that uses them.
4. **Any change to `src/judge/` prompts runs the eval.** The eval gate does
   this in CI; mention the score change in the PR.
5. **Sources are cached, rate-limited and polite to free APIs**: honour each
   API's published limits, send a descriptive User-Agent with no personal
   details, back off on 429 and 5xx, and never refetch what the cache holds.
6. **Papers judged per run are capped by config**, never by a literal in code.
7. **Routes orchestrate.** `src/app/` validates input, calls a module and shapes
   the response. No business logic there.
8. **Extract on the second use**, not the first. **Small diffs**: don't
   refactor unrelated code in a feature PR.

## Before finishing

- No duplicated logic you could have reused.
- Names match `GLOSSARY.md`.
- Each new module has a test through its public interface (LLM calls mocked;
  the eval is the only place that calls the real model in CI).
