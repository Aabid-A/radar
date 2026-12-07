# 3. Gemini API for Radar's own model calls

Date: 2026-12-07. Status: accepted. Supersedes the "Claude API" line of ADR 1.

## Context

Radar's judge, reading-path summaries, check questions and thread drafts call
an LLM. ADR 1 chose the Claude API. The owner already has a Gemini API key,
and Gemini has a free tier that may cover eval runs and early weekly judging,
while the Claude API needs separately billed credits. Nothing calling a model
had been built yet, so switching was cheap.

## Decision

- Radar's own model calls use the **Gemini API**, through Google's official
  JavaScript SDK (`@google/genai`).
- The key is read from `GEMINI_API_KEY` at runtime; never stored or logged.
  The model name comes from config (`GEMINI_MODEL` overrides it), never a
  literal scattered through the code.
- **All model calls go through one small module in `src/judge/`** (the model
  adapter). The rest of the code depends on its interface, not on the SDK, so
  the provider can change again by rewriting one file. Tests mock that module.
- The eval gate reads the `GEMINI_API_KEY` repository secret.
- The factory is unchanged: workers are Claude Code agents on the owner's
  subscription (`CLAUDE_CODE_OAUTH_TOKEN`). Only the app's model calls moved.

## Consequences

- The eval score is the check on quality: if Gemini agrees with the owner's
  ratings less well than hoped, compare another model or provider through the
  same adapter and keep whichever scores higher.
- Free-tier rate limits are low; the per-run paper cap and polite retries
  (back off on 429) matter more.
