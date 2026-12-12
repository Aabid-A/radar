import { execFileSync, spawn } from "node:child_process";
import { planPull, type GitState, type PullSkip } from "./autopilot-plan";
import type { RunRecord } from "./update-runs";

const GIT_TIMEOUT_MS = 120_000;

type Git = (...args: string[]) => string;

const realGit: Git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: GIT_TIMEOUT_MS }).trim();

/**
 * Run git without blocking, so a stop signal meanwhile is still handled. Git gets its own process group: a Ctrl+C in the
 * terminal doesn't reach it, and stopping it also stops the helpers it started (git-remote-https, ssh).
 */
const gitInBackground = (args: string[], { stopOnExit }: { stopOnExit: boolean }) =>
  new Promise<void>((done, fail) => {
    const child = spawn("git", args, { stdio: "ignore", detached: true });
    const stop = () => {
      try {
        if (child.pid) process.kill(-child.pid);
      } catch {
        // Already ended.
      }
    };
    const timer = setTimeout(stop, GIT_TIMEOUT_MS);
    if (stopOnExit) process.once("exit", stop);
    const ended = (problem?: Error) => {
      clearTimeout(timer);
      process.off("exit", stop);
      if (problem) fail(problem);
      else done();
    };
    child.once("error", ended);
    child.once("exit", (code) => ended(code === 0 ? undefined : new Error(`git ${args[0]} failed`)));
  });

/**
 * The slow parts of a pull. If the run is stopped, the fetch stops with it, but a merge is left to finish, as half a merge
 * would leave changed files behind. Only the two-minute timeout ends a merge early.
 */
const realPull = {
  fetch: () => gitInBackground(["fetch", "origin", "main"], { stopOnExit: true }),
  merge: () => gitInBackground(["merge", "--ff-only", "origin/main"], { stopOnExit: false }),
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
