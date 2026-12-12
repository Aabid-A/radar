import { execFileSync } from "node:child_process";
import { planPull, type GitState, type PullSkip } from "./autopilot-plan";
import { runInBackground } from "./run-command";
import type { RunRecord } from "./update-runs";

const GIT_TIMEOUT_MS = 120_000;

type Git = (...args: string[]) => string;

const realGit: Git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: GIT_TIMEOUT_MS }).trim();

/**
 * The slow parts of a pull. If the run is stopped, the fetch stops with it, but a merge is left to finish, as half a merge
 * would leave changed files behind. Only the two-minute timeout ends a merge early.
 */
const realPull = {
  fetch: () => runInBackground("git", ["fetch", "origin", "main"], { name: "git fetch", stopOnExit: true, timeoutMs: GIT_TIMEOUT_MS }),
  merge: () => runInBackground("git", ["merge", "--ff-only", "origin/main"], { name: "git merge", stopOnExit: false, timeoutMs: GIT_TIMEOUT_MS }),
};

/** The branch and whether the working tree is clean (untracked files count as changes). */
export function readGitState(git: Git = realGit): GitState {
  return { branch: git("rev-parse", "--abbrev-ref", "HEAD"), clean: git("status", "--porcelain") === "" };
}

/** Fetch origin/main and fast-forward to it when that is safe. Never merges, rebases or resets. Call only on a clean `main`. */
export async function pullFastForward(git: Git = realGit, { fetch, merge } = realPull): Promise<NonNullable<RunRecord["pull"]>> {
  let fetched = true;
  try {
    await fetch();
  } catch {
    fetched = false;
  }
  let ahead = 0;
  let behind = 0;
  if (fetched) {
    try {
      [ahead = 0, behind = 0] = git("rev-list", "--left-right", "--count", "HEAD...origin/main").split(/\s+/).map(Number);
    } catch {
      fetched = false;
    }
  }
  const plan = planPull({ fetched, ahead, behind });
  if (plan.status !== "pulled") return plan;
  try {
    await merge();
    return { status: "pulled" };
  } catch {
    return { status: "skipped", reason: "diverged from origin/main" satisfies PullSkip };
  }
}
