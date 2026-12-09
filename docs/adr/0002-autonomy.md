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
GitHub Actions; it follows `AGENTS.md`, opens a PR and merges it (auto-merge,
or a direct squash merge if the PR is already green) when the merge policy
allows. Commits are authored as the owner with a
Claude co-author line. A daily `digest` workflow keeps one pinned "Factory
digest" issue up to date, so the owner reads one page instead of the board.

**The eval gate.** `.github/CODEOWNERS` lists only the factory itself (its
workflows `factory-*`, `checks`, `eval` and `digest`, `.github/scripts/`,
`scripts/check.sh`, `.githooks/`, `.claude/`, `AGENTS.md`,
`CODING_STANDARDS.md` and CODEOWNERS), not `src/judge/` or `evals/`, and not
feature workflows such as the daily import: those merge through the normal
checks like other feature code. Instead, the `eval` workflow scores the judge on the
PR and on main against the owner's hand-rated eval set, three runs each, and
fails if the mean Spearman rank correlation with the owner's opportunity
scores drops by more than the threshold. The threshold is not a fixed number
of points: it is `spreadMultiplier` (2) times the larger run-to-run spread
(standard deviation over runs), never below `minThreshold` (1), because a
model judge is noisy and a fixed margin is either too tight (flaky) or too
loose (lets real regressions through). Top-5 overlap is reported but not
gated. So judge changes can merge without the owner, but not if they make the
judge worse. The gate's settings come from main's `evals/config.json`, so a PR
can't loosen its own gate. Until `github/setup.sh`'s ruleset includes it, the `eval` job is advisory
and the merge policy makes agents check it before merging.

## What still needs the owner

- Merging any PR that touches a CODEOWNERS path (the factory loop, its gates,
  checks, hooks and agent instructions).
- Checking `human-verified` issues, used only for: rating the eval set,
  approving the look of a new page, and anything needing accounts or
  credentials. Their PRs merge like any other (`Refs`, not `Closes`); the
  issue stays open until the owner has checked.
- Issues labelled `needs-human` or `parked`, listed in the Factory digest.
- Secrets, repository variables, the ruleset, and turning the loop on or off.

## Update (2026-12-09): agents merge

At first agents could only turn on auto-merge, and parked anything
`human-verified` or a one-way door. In practice the owner merged without
reading the branches, so those stops added delay and no safety. Two of the
first four parked PRs were gaps (GitHub refuses auto-merge on an already-green
PR; a PR parked on an API quota was never unparked). Now agents merge every PR
whose checks, eval gate and review pass, merging directly when auto-merge is
refused. Only changes to the factory's own rules (CODEOWNERS paths) wait for
the owner, because an agent that can loosen its own gates and then merge
through them has no brake.

## Consequences

- The eval set is the owner's main lever on quality; it should be re-rated as
  taste changes. Until it has rated papers, the gate passes with a notice and
  judge changes rely on review alone.
- Every eval run costs API credits; the per-run paper cap and the run count
  bound it (two judges × `runs` × `maxPapers` calls per gated PR).
