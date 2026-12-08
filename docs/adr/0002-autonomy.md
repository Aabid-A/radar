# 2. Autonomy: the factory loop and the eval gate

Date: 2026-12-07. Status: accepted.

## Context

The goal is a repo that builds itself through the code factory and needs the
owner only rarely. The risky part is the judge: a prompt change can quietly
make rankings worse while every unit test still passes.

## Decision

**The loop.** With the repo variable `FACTORY_AGENTS` set to `on`,
`factory-dispatch` labels the next unblocked issues `agent` (when a PR merges,
an issue closes, a worker frees its slot, and hourly so the loop restarts after
usage limits reset). `factory-worker` runs one Claude Code agent per issue in
GitHub Actions; it follows `AGENTS.md`, opens a PR and turns on auto-merge when
the merge policy says the PR is safe. Commits are authored as the owner with a
Claude co-author line. A daily `digest` workflow keeps one pinned "Factory
digest" issue up to date, so the owner reads one page instead of the board.

**The eval gate.** `.github/CODEOWNERS` lists only the factory itself (its
workflows `factory-*`, `checks`, `eval` and `digest`, `.github/scripts/`,
`scripts/check.sh`, `.githooks/`, `.claude/`, `AGENTS.md`,
`CODING_STANDARDS.md` and CODEOWNERS), not `src/judge/` or `evals/`, and not
feature workflows such as the daily import: those merge through the normal
checks like other feature code. Instead, the `eval` workflow scores the judge on the
PR and on main against the owner's hand-rated eval set and fails if agreement
drops by more than `evals/config.json`'s threshold (2 points). So judge changes
can merge without the owner, but not if they make the judge worse. The gate's
threshold and paper cap come from main's config, so a PR can't loosen its own
gate. Until `github/setup.sh`'s ruleset includes it, the `eval` job is advisory
and the merge policy makes agents check it before turning on auto-merge.

## What still needs the owner

- Merging any PR that touches a CODEOWNERS path (the factory loop, its gates,
  checks, hooks and agent instructions).
- `human-verified` issues, used only for: rating the eval set, approving the
  look of a new page, and anything needing accounts or credentials.
- Issues labelled `needs-human` or `parked`, listed in the Factory digest.
- Secrets, repository variables, the ruleset, and turning the loop on or off.

## Consequences

- The eval set is the owner's main lever on quality; it should be re-rated as
  taste changes. Until it has rated papers, the gate passes with a notice and
  judge changes rely on review alone.
- Every eval run costs API credits; the per-run paper cap bounds it.
