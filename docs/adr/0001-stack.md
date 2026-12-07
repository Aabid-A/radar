# 1. Stack

Date: 2026-12-07. Status: accepted.

## Context

Radar fetches papers on a schedule, asks an LLM to judge them, stores the
results and shows a weekly briefing on a website and in an email. It is built
mostly by unattended agents, so the stack should be common, strongly typed and
quick to check in CI.

## Decision

- **TypeScript on Node 22**, ESM, `strict` (plus `noUncheckedIndexedAccess`).
- **Next.js** (App Router, `src/` directory) for the web app and its routes.
- **vitest** for tests; ESLint with `eslint-config-next`.
- **Postgres** for storage in production; **SQLite** is allowed locally. The
  connection comes from `DATABASE_URL`.
- ~~**Claude API** for judging, summaries and check questions~~. Superseded
  by [ADR 3](0003-gemini.md): the **Gemini API**, key read from
  `GEMINI_API_KEY` at runtime, never stored in the repo or the database.
- `scripts/check.sh` (npm ci, lint, typecheck, test, whitespace) is the one
  command that proves a change, locally, in the pre-push hook and in CI.

## Consequences

- One language end to end; the judge, the eval and the app share types.
- Store code must keep to SQL both Postgres and SQLite accept, or hide the
  difference in `src/store/`.
- Every LLM output needs a schema, because the model's text is untrusted input.
