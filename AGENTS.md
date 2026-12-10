# Agent workflow (code factory)

This file is the factory. It tells any coding agent how to take work from an
idea to a reviewed pull request. Skills hold the detail; this file decides
which skill runs when. Keep it short: rules that a tool can check belong in
`scripts/check.sh`, and review rules belong in `CODING_STANDARDS.md`.

## How to read this file

Works with any model and harness. Skills are named like `/new-feature`. If your
harness has slash commands, run them. If not, load the skill of that name from
the skills folder (`.claude/skills`, `.agents/skills`, `.cursor/skills`, or
wherever your harness keeps them) and follow it. Where a skill mentions a
capability your harness lacks (subagents, a browser, computer use), use the
fallback it names, and say in the PR what you could not do.

## Where to look

- `GLOSSARY.md`: the project's words. Use them exactly in code, issues and PRs.
- `docs/adr/`: decisions and why. Don't undo one silently.
- `CODING_STANDARDS.md`: judgement-call rules, applied in review.
- `scripts/check.sh`: the one command that proves a change works.
- `design-references/`: the look to match for UI work.

## Pick the parts that fit the task

- Read-only reviews, explanations and investigations: no branch, commit or PR.
- Big, vague or risky work: plan it first (below).
- Code changes: all four workflow steps.
- Small docs edits: own branch plus content checks; no evidence or review loop.
- A request for a plan, review or experiment does not imply publishing it.

## Plan, then track it in issues

Needs `gh` logged in, or the GitHub MCP tools: wherever a skill says `gh`, use
the matching MCP tool if `gh` isn't available. One issue, one branch, one PR.

1. `/grill` the idea until every decision is settled; `/domain-docs` records
   terms in `GLOSSARY.md` and lasting decisions as ADRs.
2. `/to-spec` writes the spec as an issue labelled `spec`.
3. `/to-issues` splits it into small issues with acceptance criteria and blockers.
4. `/pick-issue` takes one and starts the workflow. To run several at once,
   `/dispatch` is the orchestrator: it picks a batch that won't collide, gives
   each worker a focused brief, launches them after the user's yes, and gets
   each PR reviewed by a separate context.

New project: `/new-project`. Labels: `spec`, `ready`, `in-progress`,
`needs-review`, `blocked`, `human-verified`, `needs-human`, `parked`, `agent`.

**Unattended runs** (only when the repo variable `FACTORY_AGENTS` is `on`): the
`factory-dispatch` workflow labels the next batch `agent` whenever a PR merges,
an issue closes or a worker frees its slot, and `factory-worker` runs one agent
per `agent` issue in GitHub Actions. A worker in CI never asks questions: when
blocked it comments, labels the issue `needs-human`, and stops. Never create repos, issues or labels
the user didn't confirm. Private by default. Small ad-hoc tasks can skip issues.

**Human-verified issues** (label `human-verified`) need the user to check
something by hand, such as hardware, feel or a live demo. For these the PR says
`Refs #<n>`, never `Closes`, so merging doesn't close the issue. Criteria that
need the human stay unticked, marked "(needs you)". Only the user closes the
issue. Every other issue uses `Closes #<n>`.

## Workflow

1. **Isolate.** `/new-feature`: own worktree and branch from `origin/main`.
   Never build on `main`.
2. **Build.** Follow `/code-structure` and the repo's existing architecture.
   Reuse before writing new. For user-facing UI, follow `/ui-design`.
3. **Prove.** Run `scripts/check.sh`. For changed behaviour, `/prove`: the
   failure before the fix and the success after, driving the app with
   `/verify-<app>` (made once by `/create-verification-skill`). For UI, `/design-review`.
4. **Ship.** `/ship`: commit, rebase, push, open the PR (`/pr` writes the body),
   then `/review-loop` until the gate passes. End with the PR URL.

When a task went badly, the user corrects a repeated mistake, or every few PRs,
run `/retro` to make the mistake impossible and update the rule table below.

Run `/unslop` over commit messages, PR text and docs before posting them.

## Brakes

- `scripts/check.sh` runs locally, in the git `pre-push` hook and in CI. A
  failing check is a stop, not a suggestion.
- Git hooks (`.githooks/`) and, in Claude Code, a guardrail hook block commits
  on `main`, pushes to `main`, plain force-push, `reset --hard` and `clean -f`.
  Don't work around them; if one blocks you, stop and say why you needed it.
- Review runs on two axes (standards and spec) in `/review-loop`. A bug
  finding counts only with a run that shows it.
- On GitHub, the ruleset "factory: protect main" (set up by
  `github/setup.sh` in the factory) blocks direct pushes, force-pushes and
  merges without a PR and passing `checks`. It applies to every agent and person.

## Merge policy

Agents merge their own PRs, except changes to the factory's rules. The owner
doesn't read most branches, so a human click adds delay, not safety. The
safety is in the checks, the eval gate and the review. An agent merges a PR
when all of these hold on the final commit:
- `/review-loop` passed, with no open bug findings;
- the ruleset's checks (`checks`, `pr-hygiene`) passed;
- if the diff touches `src/judge/` or `evals/`, the `eval` job passed. The
  ruleset doesn't require it (it is advisory), so check it yourself;
- the diff touches no path listed in `.github/CODEOWNERS` (the factory's
  rules: its workflows, gates, checks, hooks and agent instructions).

How: turn on auto-merge (`gh pr merge <n> --auto --squash`) so GitHub merges
once the checks pass. If GitHub refuses because the PR is already mergeable
("clean status"), merge it directly: `gh pr merge <n> --squash`, or in a cloud
session `gh api -X PUT repos/{owner}/{repo}/pulls/<n>/merge -f merge_method=squash`.
Never bypass the ruleset (no admin merges, no disabling checks).

- `human-verified` issues: merge as usual. The PR says `Refs #<n>`, so the
  issue stays open until the owner has checked the result.
- A PR that touches a CODEOWNERS path is **parked**: label the issue
  `parked`, say why in a PR comment, and leave the merge to the owner.
- A PR stuck on something outside the code (an API quota, a missing secret)
  is `needs-human`, not parked. Whoever re-runs it after the fix applies this
  policy again and merges it if it passes.

If "Auto-merge" in Conventions is `off`, park every PR.

## Rules and what enforces them

`/retro` keeps this table. A rule enforced by "nothing yet" that breaks again
gets fixed at a higher level (structure, types, a check, a test).

| Rule | Enforced by |
|---|---|
| No commits or pushes to `main` | GitHub ruleset, `.githooks/`, guardrail hook |
| Checks pass before merge | GitHub ruleset (required `checks`), `pre-push` hook |
| Factory-rule changes (CODEOWNERS paths) merge only by the owner | merge policy, applied by `/ship` (review) |
| Agent PRs merge only after a review by a context that didn't write them | `factory-worker`: the worker never merges; a separate reviewer run reviews and merges; a guard flags any PR merged before review |
| Judge prompt changes merge only through the eval gate | `eval` workflow (advisory), merge policy |
| Commits authored as the owner with a Claude co-author line | `factory-worker` git config and commit-msg hook; review elsewhere |
| LLM output validated against a schema; no API keys stored or logged | review (`CODING_STANDARDS.md`) |

## Multi-agent rules

- One worktree and branch per task and per agent. Never touch another agent's
  worktree, branch or uncommitted work.
- Only `--force-with-lease`, only on your own task branch.
- Scope check before starting: skim open PRs' changed files. Stop and ask only
  when changes conflict in behaviour or ownership is unclear.
- Worktrees don't isolate ports or databases. Confirm a port answers your
  process; no schema experiments on a shared database.
- Regenerate lockfiles on conflict; never hand-merge them.
- Merge only through the merge policy above. Keep the worktree until the PR is
  merged or closed.

## Periodic: untangle the codebase

`/untangle-codebase` is optional and not bundled. If you have it, run it only
when asked, or suggest it when the repo has grown messy or after about ten
merged PRs: from green checks, in its own branch and PR, behaviour unchanged,
and ask before it removes comments or tests.

## Done means

- Changes stay inside the task's scope.
- `scripts/check.sh` passes on the final commit, and CI is green.
- The PR follows `/pr`: sketch, evidence, criteria, merge danger.
- For UI changes, `/design-review` screenshots are in the PR.
- The review gate passed, or you report the real result and what is open.
  Never claim success you didn't get.

## Conventions

- Stack: TypeScript on Node 22, ESM, strict; Next.js (App Router, `src/`);
  vitest; Postgres (SQLite allowed locally); Gemini API for the judge,
  summaries and check questions, key from `GEMINI_API_KEY` at runtime. See
  `docs/adr/0001-stack.md` and `docs/adr/0003-gemini.md`. (Factory workers
  still run on Claude Code; that is separate.)
- Check command: `scripts/check.sh` (npm ci, lint, typecheck, test, git diff --check).
- Commit author: `Aabid-A <200428559+Aabid-A@users.noreply.github.com>`; every
  commit message ends with a `Co-Authored-By: Claude ...` line.
- Branch prefix: `agent/`
- Review gate: A (two-axis review). See `skills/review-loop/SKILL.md`.
- Auto-merge: on   <!-- on: agents merge per Merge policy | off: park every PR -->
- GitHub ruleset: applied ("factory: protect main", required checks `checks`
  and `pr-hygiene`; squash, auto-merge and delete-branch-on-merge on).
- Eval gate: `.github/workflows/eval.yml`, job `eval`, advisory (not in the
  ruleset's required checks, which `setup.sh` fixes to `checks` and `pr-hygiene`).
- Judge prompt changes merge only through the eval gate.
- Cloud sessions: use `gh api` (REST) for PRs and issues.
- Use `human-verified` only for: rating the eval set, approving the look of a
  new page, and anything needing accounts or credentials.
- Style mode: A quiet light (calm, editorial, readable like a good newsletter)
- Main references: <!-- chosen with the first briefing page; see design-references/INDEX.md -->

## Checks in this repo

- `scripts/check.sh`: whitespace (`git diff --check`), `npm ci`, `npm run lint`,
  `npm run typecheck`, `npm test` (vitest).
- `npm run eval`: scores the judge against the eval set (see `evals/README.md`).
  Runs in CI through the eval gate; costs API credits, so don't run it in a loop.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
